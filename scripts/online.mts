// `npm run online`: gets the CRM ready for your phone. It moves your data to your own Supabase project, points this computer at it,
// and copies the settings Vercel needs to the clipboard. You paste both secrets yourself; nothing is printed or sent anywhere else.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import postgres from 'postgres';
import { applySchema } from '../src/lib/apply-schema';
import { schemaOptions } from '../src/lib/db-schema';

const fail = (m: string): never => { console.error(`\n✖ ${m}`); process.exit(1); };
if (!existsSync('.env.local')) fail('Open the CRM once first (the desktop icon, or npm run local).');
process.loadEnvFile('.env.local');

/** Reads one line without showing it. */
async function secret(ask: string): Promise<string> {
  if (!process.stdin.isTTY) return fail('Run this in a normal terminal window.');
  process.stdout.write(ask);
  process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.setEncoding('utf8');
  return new Promise((ok) => {
    let v = '';
    const on = (d: string) => {
      for (const c of d.replace(/\x1b\[20[01]~/g, '')) {
        if (c === '\r' || c === '\n') { process.stdin.off('data', on).setRawMode(false).pause(); process.stdout.write('\n'); ok(v.trim()); return; }
        if (c === '\x03') process.exit(1);
        if (c === '\x7f' || c === '\b') { if (v) { v = v.slice(0, -1); process.stdout.write('\b \b'); } } else { v += c; process.stdout.write('•'); }
      }
    };
    process.stdin.on('data', on);
  });
}

let url = process.env.DATABASE_URL ?? '';
if (!url) {
  console.log(`1. Open your project on supabase.com and press Connect at the top.
2. Choose "Session pooler" and copy the address. It starts with postgresql:// and ends with :5432/postgres
3. Put your database password in place of [YOUR-PASSWORD]. (Forgot it? Project Settings → Database → Reset password.)\n`);
  url = await secret('Paste the address here and press Enter (it stays hidden): ');
}
if (/\[YOUR-PASSWORD\]/i.test(url)) fail('The address still says [YOUR-PASSWORD]. Put your database password there and run this again.');
let host = ''; try { const u = new URL(url); host = u.hostname; if (!/^postgres(ql)?:$/.test(u.protocol) || !u.password) throw 0; if (u.port === '6543') fail('That is the Transaction pooler. Choose "Session pooler" (port 5432).'); } catch { fail('That does not look like a database address. If the password has signs like @ or #, reset it to letters and numbers.'); }
if (/^db\..*supabase\.co$/.test(host)) fail('That is the direct address, which often does not work from home or Vercel. Choose "Session pooler".');

const connect = () => postgres(url, { ssl: /127\.0\.0\.1|localhost/.test(host) ? false : 'require', prepare: false, max: 1, onnotice: () => {}, connect_timeout: 20, connection: schemaOptions(url) });
let remote = connect();
try { await remote`select 1`; } catch (e) { fail(`Could not connect: ${(e as Error).message}`); }
const schema = await applySchema(remote, url);
await remote.end(); remote = connect();
const [{ s }] = await remote`select current_schema() s`;
if (s !== schema) fail(`Connected, but it opened "${s}" instead of "${schema}". Make sure it is the Session pooler address.`);
console.log(`✔ Supabase is ready (tables are in "${schema}")`);

// ── Your data from this computer. Rows that are already online are left as they are. ──
type Q = (q: string) => Promise<Record<string, string>[]>;
let read: Q, done = async () => {};
if (existsSync(process.env.LOCAL_DB_DIR || '.data/pg')) {
  const running = postgres(`postgres://postgres:postgres@127.0.0.1:${process.env.LOCAL_DB_PORT || 54329}/postgres`, { max: 1, prepare: false, connect_timeout: 3, onnotice: () => {} });
  try { await running`select 1`; read = async (q) => [...(await running.unsafe(q))] as never; done = () => running.end(); }
  catch {
    await running.end({ timeout: 1 }).catch(() => {});
    const { PGlite } = await import('@electric-sql/pglite');
    const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
    const db = await PGlite.create({ dataDir: process.env.LOCAL_DB_DIR || '.data/pg', extensions: { pgcrypto } });
    read = async (q) => (await db.query(q)).rows as never; done = () => db.close();
  }
  let left = (await read(`select tablename from pg_tables where schemaname = 'public' order by 1`)).map((t) => t.tablename), copied = 0, why = '';
  // A table that points at another one can only go in after it, so whatever fails is tried again on the next round.
  for (let round = 0; left.length && round < 6; round++) {
    const again: string[] = [];
    for (const t of left) {
      const [{ rows }] = await read(`select coalesce(json_agg(x), '[]')::text as rows from public."${t}" x`);
      if (rows === '[]') continue;
      try { copied += (await remote.unsafe(`insert into "${t}" select * from json_populate_recordset(null::"${t}", $1::text::json) on conflict do nothing`, [rows])).count; }
      catch (e) { again.push(t); why = (e as Error).message; }
    }
    if (again.length === left.length) break;
    left = again;
  }
  await done();
  if (left.length) fail(`Copied ${copied} rows, but not: ${left.join(', ')} (${why}). Nothing on this computer changed. Run it again or send me this line.`);
  console.log(`✔ Copied ${copied} rows from this computer. The local copy is still in .data`);
}
const [{ owners }] = await remote`select count(*)::int owners from users where role = 'owner'`;
await remote.end();

// ── This computer now uses the same database, so the phone and the desktop always show the same thing. ──
let file = readFileSync('.env.local', 'utf8');
const set = (k: string, v: string) => { const line = `${k}=${v}`, re = new RegExp(`^${k}=.*$`, 'm'); file = re.test(file) ? file.replace(re, () => line) : `${file.trimEnd()}\n${line}\n`; };
set('DATABASE_URL', url);
if (!process.env.SETUP_TOKEN) { process.env.SETUP_TOKEN = randomBytes(24).toString('hex'); set('SETUP_TOKEN', process.env.SETUP_TOKEN); }
writeFileSync('.env.local', file);
console.log('✔ This computer uses Supabase from the next start');

const block = [['DATABASE_URL', url], ['AUTH_SECRET', process.env.AUTH_SECRET], ['CRON_SECRET', process.env.CRON_SECRET], ['SETUP_TOKEN', process.env.SETUP_TOKEN]].map(([k, v]) => `${k}=${v}`).join('\n');
const clip = process.platform === 'win32' ? 'clip' : process.platform === 'darwin' ? 'pbcopy' : null;
const ok = clip && !process.argv.includes('--no-clipboard') && spawnSync(clip, { input: block }).status === 0;
console.log(ok ? '✔ The settings for Vercel are on your clipboard. They are secrets: paste them only in Vercel, then copy something else.' : '• Copy DATABASE_URL, AUTH_SECRET, CRON_SECRET and SETUP_TOKEN from .env.local into Vercel yourself.');
console.log(`
Next:
1. Open https://vercel.com/new and import the GitHub repo seif-CRM.
2. Open Environment Variables, click the first Key box and press Ctrl+V. All four fill in.
3. Press Deploy, and copy the address you get.
4. In the CRM on this computer: Connections → Public address → paste it.
5. On the phone open that address, log in${owners ? ' with the same email and password' : ''}, then Install app (Android) or Share → Add to Home Screen (iPhone).
Close the CRM window and open it again from its icon to switch to Supabase.`);
process.exit(0);
