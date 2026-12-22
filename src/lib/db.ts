import postgres from 'postgres';
import { env, isProd } from './env';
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
    idle_timeout: process.env.VERCEL ? 20 : 120, // opening a connection from home to an online database takes about a second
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

/** Plain-JSON copy of DB rows (Dates → ISO strings, bigint/numeric → string) for passing to client components. */
export function plain<T>(rows: T): T {
  return JSON.parse(JSON.stringify(rows));
}
