import { AsyncLocalStorage } from 'node:async_hooks';
import postgres from 'postgres';
import { env, isProd } from './env';
import { patient } from './net';
import { schemaOptions } from './db-schema';

declare global {
  // eslint-disable-next-line no-var
  var __sql: ReturnType<typeof postgres> | undefined;
}

function connect() {
  const url = env('DATABASE_URL');
  if (!url) throw new Error('DATABASE_URL is not set');
  const remote = /supabase\.(co|com)|pooler\.|neon\.tech|sslmode=require/.test(url) || env('DATABASE_SSL') === 'true';
  return postgres(url, {
    max: Number(env('DATABASE_POOL_MAX')) || (isProd() ? 3 : 8),
    prepare: false, // required for Supabase transaction pooler (port 6543)
    ssl: remote ? 'require' : false,
    idle_timeout: process.env.VERCEL ? 20 : 45 * 60, // from home, opening a connection to an online database takes one to four seconds, so it stays open
    max_lifetime: process.env.VERCEL ? undefined : 6 * 3600,
    connect_timeout: 15,
    onnotice: () => {},
    connection: schemaOptions(url),
  });
}

// Lazy singleton so `next build` never needs a DB connection.
export const sql: ReturnType<typeof postgres> = new Proxy((() => {}) as unknown as ReturnType<typeof postgres>, {
  apply(_t, _this, args) {
    globalThis.__sql ??= connect();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (globalThis.__sql as any)(...args);
  },
  get(_t, prop) {
    globalThis.__sql ??= connect();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const v = (globalThis.__sql as any)[prop];
    return typeof v === 'function' ? v.bind(globalThis.__sql) : v;
  },
});

// ───── What the laptop read ─────
// One question to the database takes a tenth of a second from home, and over a second when the line is bad. A page asks many, some after each other.
// So on the laptop a page shows at once what was read last, and the same questions are asked again behind it. When an answer changed, the page is told (components/fresh.tsx).
const now = new AsyncLocalStorage<true>();
/** Everything asked inside is asked now: for the agent, for reports and for whatever decides something. */
export const asFresh = <T>(f: () => PromiseLike<T>): Promise<T> => now.run(true, async () => await f()); // a question is only asked when it is waited for, so that happens in here
type Rows = Awaited<ReturnType<typeof sql>>;
type Kept = { rows?: Rows; same: string; at: number; used: number; run: () => Promise<Rows>; going?: Promise<Rows>; round: number };
type Store = { map: Map<string, Kept>; round: number; changed: number };
declare global {
  // eslint-disable-next-line no-var
  var __kept: Store | undefined;
}
const store = () => (globalThis.__kept ??= { map: new Map(), round: 0, changed: 0 });
const keeps = () => (process.env.KEEP_READS ? process.env.KEEP_READS === '1' : !process.env.VERCEL && isProd() && /localhost|127\.0\.0\.1/.test(env('APP_URL') || 'localhost'));
const LONGEST = 20 * 60_000, FRESH = 1500;
type Q = { strings?: TemplateStringsArray; args?: unknown[]; first?: unknown; rest?: unknown[]; value?: unknown };
/** The whole question as text, with the parts and values in it. */
const wording = (q: Q): string => JSON.stringify([q.strings, (q.args ?? []).map((a) => (a && typeof a === 'object' && Array.isArray((a as Q).strings) ? wording(a as Q) : a))]);
const plainText = (q: Q): string => (q.strings ?? []).map((s, i) => { const a = q.args?.[i] as Q | undefined; return s + (a && typeof a === 'object' && Array.isArray(a.strings) ? plainText(a) : ''); }).join(' ');
const onlyReads = (t: string) => /^\s*(select|with)\b/i.test(t) && !/\b(insert\s+into|update\s+\w+\s+set|delete\s+from|nextval|for\s+update)\b/i.test(t);
const copy = (rows: Rows) => Object.assign(rows.map((r) => ({ ...r })), { count: rows.count }) as unknown as Rows;

function ask(k: Kept): Promise<Rows> {
  const round = store().round;
  return (k.going ??= patient(k.run).then((rows) => {
    const same = JSON.stringify(rows); if (k.rows && k.same !== same && k.round === round) store().changed++;
    Object.assign(k, { rows, same, at: Date.now(), round }); return rows;
  }).finally(() => { k.going = undefined; }));
}
/** The same as `sql`, for questions of a page. Never for a decision about money or for something that was changed a line before. */
export const look: typeof sql = new Proxy(sql, {
  apply(_t, _this, args) {
    const make = () => (sql as unknown as (...a: unknown[]) => PromiseLike<Rows>)(...args), q = make() as PromiseLike<Rows> & Q;
    if (!(args[0] as { raw?: unknown })?.raw || !keeps()) return q;
    Object.defineProperty(q, 'then', { configurable: true, value: (ok: never, no: never) => {
      if (!onlyReads(plainText(q))) return make().then(ok, no);
      const { map, round } = store(), key = wording(q); let k = map.get(key);
      if (!k) { if (map.size > 600) for (const [x, y] of [...map].sort((a, b) => a[1].used - b[1].used).slice(0, 200)) if (!y.going) map.delete(x); map.set(key, (k = { same: '', at: 0, used: 0, round, run: () => Promise.resolve(make()) })); }
      k.used = Date.now();
      const good = !now.getStore() && k.rows && k.round === round && k.used - k.at < LONGEST;
      if (good && k.used - k.at > FRESH) void ask(k).catch(() => {});
      return (good ? Promise.resolve(k.rows!) : (k.going && k.round !== round ? k.going.catch(() => {}).then(() => ask(k!)) : ask(k))).then(copy).then(ok, no);
    } });
    return q;
  },
});
/** After a change made here: nothing that was read before counts any more. What was on a page lately is read again at once, so the next page does not wait. */
export async function forget() { const s = store(); s.round++; const lately = Date.now() - 5 * 60_000; for (const k of s.map.values()) if (k.used > lately && k.rows) void (k.going ?? Promise.resolve()).catch(() => {}).then(() => (k.round === s.round ? k.rows! : ask(k))).catch(() => {}); }
/** Goes up when something on a page was found to be different from what was shown. */
export const changes = () => store().changed;
/** Opens a few connections before the first page needs them. */
export const warmUp = () => Promise.all(Array.from({ length: 5 }, () => sql`select pg_sleep(0.05)`)).catch(() => {});

/** Plain-JSON copy of DB rows (Dates → ISO strings, bigint/numeric → string) for passing to client components. */
export function plain<T>(rows: T): T {
  return JSON.parse(JSON.stringify(rows));
}
