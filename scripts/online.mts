// `npm run online`: gets the CRM ready for your phone. It moves your data to your own Supabase project, points this computer at it,
// and, if you say yes (or add --yes), puts it online on your own Vercel account. You paste the database address yourself; secrets are never printed.
// With --db=<address without the password> it asks only for the password.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import postgres from 'postgres';
import { applySchema } from '../src/lib/apply-schema';
import { schemaOptions } from '../src/lib/db-schema';
import { findVercel } from '../src/lib/computer-login';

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

async function line(ask: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const v = await new Promise<string>((ok) => { rl.question(ask, ok); rl.once('close', () => ok('')); });
  rl.close();
  return v.trim();
}

/** People paste passwords with signs that an address cannot hold as they are. */
const plain = (v: string) => { try { return decodeURIComponent(v); } catch { return v; } };
const tidy = (a: string) => a.trim().replace(/^(postgres(?:ql)?:\/\/[^:/@]+:)(.*)(@[^@]+)$/, (_, start: string, pw: string, end: string) => start + encodeURIComponent(plain(pw)) + end);
const withPassword = (address: string, pw: string) => { const u = new URL(address); u.password = encodeURIComponent(pw); return u.toString(); };
const askPassword = () => secret('Paste your Supabase database password and press Enter (it stays hidden): ');

let url = process.env.DATABASE_URL || process.argv.find((a) => a.startsWith('--db='))?.slice(5) || '';
if (url) {
  const known = (() => { try { return new URL(url); } catch { return fail('The address after --db= is not right.'); } })();
  if (!known.password) {
    console.log(`Your database is on Supabase: ${known.hostname}\nForgot its password? In Supabase press Connect, then "Reset database password", and copy the new one.\n`);
    url = withPassword(url, await askPassword());
  }
} else {
  console.log(`1. Open your project on supabase.com and press Connect at the top.
2. Choose "Session pooler" and copy the address. It starts with postgresql:// and ends with :5432/postgres
3. Put your database password in place of [YOUR-DATABASE-PASSWORD]. (Forgot it? Press "Reset database password" on the same page.)\n`);
  url = tidy(await secret('Paste the address here and press Enter (it stays hidden): '));
}
if (/(\[|%5B)YOUR-/i.test(url)) fail('The address still says [YOUR-DATABASE-PASSWORD]. Put your database password there and run this again.');
let host = ''; try { const u = new URL(url); host = u.hostname; if (!/^postgres(ql)?:$/.test(u.protocol) || !u.password) throw 0; if (u.port === '6543') fail('That is the Transaction pooler. Choose "Session pooler" (port 5432).'); } catch { fail('That does not look like a database address.'); }
if (/^db\..*supabase\.co$/.test(host)) fail('That is the direct address, which often does not work from home or Vercel. Choose "Session pooler".');

const connect = (to = url) => postgres(to, { ssl: /127\.0\.0\.1|localhost/.test(host) ? false : 'require', prepare: false, max: 1, onnotice: () => {}, connect_timeout: 20, connection: schemaOptions(to) });
let remote = connect();
for (let tries = 1; ; tries++) {
  try { await remote`select 1`; break; }
  catch (e) {
    await remote.end({ timeout: 1 }).catch(() => {});
    const why = (e as Error).message;
    // Supabase blocks an address for a while after many wrong passwords, so not more than three.
    if (!/password|SASL|SCRAM/i.test(why) || tries === 3 || !process.stdin.isTTY) fail(`Could not connect: ${why}`);
    console.log('Supabase did not accept that password. Paste it again, without the [ ] signs.');
    url = withPassword(url, await askPassword());
    remote = connect();
  }
}
const schema = await applySchema(remote, url);
await remote.end(); remote = connect();
const [{ s }] = await remote`select current_schema() s`;
if (s !== schema) fail(`Connected, but it opened "${s}" instead of "${schema}". Make sure it is the Session pooler address.`);
console.log(`✔ Supabase is ready (tables are in "${schema}")`);

// Online, several copies of the CRM can run at once, and port 5432 has only a few places. Port 6543 shares them, so Vercel gets that one if it answers the same.
let online = url;
if (/\.pooler\.supabase\.com$/.test(host)) {
  const shared = connect(url.replace(':5432/', ':6543/'));
  try { const [{ s }] = await shared`select current_schema() s`; if (s === schema) online = url.replace(':5432/', ':6543/'); } catch { /* port 5432 works too */ }
  await shared.end({ timeout: 1 });
}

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
  await applySchema(remote, url); // puts the counters behind the copied rows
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

const vars = [['DATABASE_URL', online], ['AUTH_SECRET', process.env.AUTH_SECRET], ['CRON_SECRET', process.env.CRON_SECRET], ['SETUP_TOKEN', process.env.SETUP_TOKEN], ['DATABASE_POOL_MAX', '2']] as [string, string][];
const phone = `On the phone: open that address, log in${owners ? ' with the same email and password' : ''}, then Install app (Android) or Share → Add to Home Screen (iPhone).
Close the CRM window and open it again from its icon to switch to Supabase.`;

// ── Vercel: with the sign-in of its own program, the rest needs no copying. ──
const cli = findVercel(), NAME = 'seif-crm';
/** Runs the Vercel program. The certificates of Windows are trusted, because antivirus programs that check HTTPS add theirs there. */
const vercel = (args: string[], o: { input?: string; show?: boolean } = {}) => {
  const r = spawnSync(process.execPath, [cli!, ...args], { input: o.input ?? '', encoding: 'utf8', stdio: ['pipe', 'pipe', o.show ? 'inherit' : 'pipe'], env: { ...process.env, NODE_USE_SYSTEM_CA: '1' } });
  return { ok: r.status === 0, out: r.stdout ?? '', err: `${r.stderr ?? ''}${r.stdout ?? ''}` };
};
const who = cli ? vercel(['whoami']) : null;
if (who?.ok && (process.argv.includes('--yes') || /^y/i.test(await line(`\nPut the CRM online now with your Vercel account "${who.out.trim().split('\n').at(-1)}"? It becomes the project "${NAME}", and only people with an account in the CRM can log in. [y/N] `)))) {
  const need = (r: { ok: boolean; err: string }, what: string) => { if (!r.ok) fail(`Vercel stopped at "${what}": ${r.err.trim().slice(-400)}\nYour data is safe in Supabase. Run this again after fixing it.`); };
  const project = () => { const r = vercel(['api', `/v9/projects/${NAME}`, '--raw']); try { return r.ok ? JSON.parse(r.out) : null; } catch { return null; } };
  if (!project()) {
    // Joined to GitHub, so every later push goes online by itself. Without access to the repo it is made without that.
    const make = (git: boolean) => vercel(['api', '/v10/projects', '--raw', '-X', 'POST', '--input', '-'], { input: JSON.stringify({ name: NAME, framework: 'nextjs', ...(git ? { gitRepository: { type: 'github', repo: 'seifmohamedbahat-web/seif-CRM' } } : {}) }) });
    if (!make(true).ok) { need(make(false), 'create the project'); console.log('• Not joined to GitHub. After an update, run npm run online again.'); }
  }
  // Written here instead of `vercel link`, which can replace .env.local with the settings it downloads.
  const p = project();
  if (!p?.id) fail('The Vercel project could not be opened. Run this again.');
  mkdirSync('.vercel', { recursive: true });
  writeFileSync('.vercel/project.json', JSON.stringify({ projectId: p.id, orgId: p.accountId, projectName: NAME }));
  for (const [k, v] of vars) need(vercel(['env', 'add', k, 'production', '--force', '--sensitive', '--yes'], { input: v }), `save ${k}`);
  // .vercelignore lets only the site through. This looks at the real list once more before anything is sent.
  const listed = (() => { try { return (JSON.parse(vercel(['deploy', '--dry']).out).files as { path: string }[]).map((f) => f.path); } catch { return []; } })();
  const secretFile = listed.find((f) => /^\.(?!vercelignore)/.test(f));
  if (secretFile) fail(`Stopped before sending anything: "${secretFile}" must not leave this computer. Get .vercelignore back from GitHub and run this again.`);
  console.log('✔ Settings saved in Vercel. Building, about three minutes…');
  need(vercel(['deploy', '--prod', '--yes'], { show: true }), 'build');
  const names: string[] = project()?.targets?.production?.alias ?? [];
  const site = names.filter((n) => n.endsWith('.vercel.app')).sort((x, y) => x.length - y.length)[0] ?? names[0];
  if (!site) fail('It is online, but its address was not found. Open vercel.com, copy it, and paste it in Connectors → Public address.');
  set('PUBLIC_URL', `https://${site}`); writeFileSync('.env.local', file);
  const up = await fetch(`https://${site}/login`).then((r) => r.status, () => 0);
  console.log(`\n✔ Online: https://${site}${up === 200 ? '' : ` (it answered ${up || 'nothing'}; open it and check)`}\n\n${phone}`);
  process.exit(0);
}

const block = vars.map(([k, v]) => `${k}=${v}`).join('\n');
const clip = process.platform === 'win32' ? 'clip' : process.platform === 'darwin' ? 'pbcopy' : null;
const ok = clip && !process.argv.includes('--no-clipboard') && spawnSync(clip, { input: block }).status === 0;
console.log(ok ? '✔ The settings for Vercel are on your clipboard. They are secrets: paste them only in Vercel, then copy something else.' : '• Copy DATABASE_URL, AUTH_SECRET, CRON_SECRET and SETUP_TOKEN from .env.local into Vercel yourself.');
console.log(`
Next:
1. Open https://vercel.com/new and import the GitHub repo seif-CRM.
2. Open Environment Variables, click the first Key box and press Ctrl+V. All of them fill in.
3. Press Deploy, and copy the address you get.
4. In the CRM on this computer: Connectors → Public address → paste it.
5. ${phone}`);
process.exit(0);
