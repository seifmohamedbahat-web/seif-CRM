// `npm run local`: the whole CRM on this computer with one command.
// Uses DATABASE_URL from .env.local when you set one (e.g. Supabase). Otherwise it runs a private Postgres
// (PGlite) from ./.data/pg, so nothing else has to be installed.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';

const PORT = Number(process.env.PORT || 3000);
const DB_PORT = Number(process.env.LOCAL_DB_PORT || 54329);

const free = (port: number) => new Promise<boolean>((ok) => {
  const s = createServer().once('error', () => ok(false)).once('listening', () => s.close(() => ok(true)));
  s.listen(port, '127.0.0.1');
});

if (!existsSync('.env.local')) {
  writeFileSync('.env.local', [
    '# Created by `npm run local`. Never commit this file.',
    `AUTH_SECRET=${randomBytes(48).toString('base64url')}`,
    `CRON_SECRET=${randomBytes(24).toString('hex')}`,
    `APP_URL=http://localhost:${PORT}`,
    '# Optional: put your Supabase pooler URL here to use it instead of the local database.',
    '# DATABASE_URL=',
    '',
  ].join('\n'));
  console.log('• created .env.local');
}
process.loadEnvFile('.env.local');
if (!(await free(PORT))) { console.error(`Port ${PORT} is busy. Is the CRM already running? Or use: PORT=3001 npm run local`); process.exit(1); }

let stop = async () => {};
if (!process.env.DATABASE_URL) {
  if (!(await free(DB_PORT))) { console.error(`Port ${DB_PORT} is busy: the local database is already open in another window.`); process.exit(1); }
  const { PGlite } = await import('@electric-sql/pglite');
  const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  const dir = process.env.LOCAL_DB_DIR || '.data/pg';
  mkdirSync(dir, { recursive: true });
  const db = await PGlite.create({ dataDir: dir, extensions: { pgcrypto } });
  await db.exec(readFileSync('db/schema.sql', 'utf8'));
  const server = new PGLiteSocketServer({ db, port: DB_PORT, host: '127.0.0.1', maxConnections: 20 });
  await server.start();
  process.env.DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${DB_PORT}/postgres`;
  // PGlite is one Postgres session shared by every socket, so parallel connections would overwrite each other's statements.
  process.env.DATABASE_POOL_MAX = '1';
  stop = async () => { await server.stop(); await db.close(); };
  console.log(`✔ local database ready (${dir})`);
}
else {
  // Your own database (e.g. Supabase): create or update the tables first. Safe to run every time.
  // From the icon only when the tables really changed: asking a database in another country about every table takes long, and a bad line would stop the start.
  const { createHash } = await import('node:crypto'), now = createHash('sha256').update(readFileSync('db/schema.sql')).update(process.env.DATABASE_URL).digest('hex'), mark = '.data/tables-done';
  if (!process.argv.includes('--prod') || !existsSync(mark) || readFileSync(mark, 'utf8') !== now) { await import('./migrate.mts'); mkdirSync('.data', { recursive: true }); writeFileSync(mark, now); }
}

const next = spawn(process.execPath, ['node_modules/next/dist/bin/next', process.argv.includes('--prod') ? 'start' : 'dev', '-H', 'localhost', '-p', String(PORT)], {
  stdio: 'inherit',
  // Trust the certificates Windows trusts. Antivirus programs that check HTTPS (Avast, Kaspersky…) add their own there, and without it every connection fails.
  env: { ...process.env, NODE_USE_SYSTEM_CA: '1' },
});
let closing = false;
const shutdown = async (code = 0) => { if (closing) return; closing = true; next.kill(); await stop().catch(() => {}); process.exit(code); };
next.on('exit', (code) => shutdown(code ?? 0));
process.on('SIGINT', () => shutdown());
process.on('SIGTERM', () => shutdown());
process.on('SIGHUP', () => shutdown()); // the window was closed
if (process.send) process.on('message', (m) => { if (m === 'stop') shutdown(); }); // from the desktop icon
