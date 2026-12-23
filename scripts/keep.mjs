// Keeps the CRM server open on this computer: starts it, and starts it again a few seconds after it stops, for any reason.
// It has no window and does not belong to any window or terminal, so closing the app window never stops it.
// Started by scripts/open.mjs (the desktop icon, and the task that runs at sign-in). What the server prints goes to .data/server.log.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
mkdirSync('.data', { recursive: true });

// One keeper at a time.
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
if (existsSync('.data/keeper.pid')) { const old = Number(readFileSync('.data/keeper.pid', 'utf8')); if (old && old !== process.pid && alive(old)) process.exit(0); }
writeFileSync('.data/keeper.pid', String(process.pid));

const LOG = '.data/server.log';
if (existsSync(LOG) && statSync(LOG).size > 2_000_000) writeFileSync(LOG, '');
const note = (m) => appendFileSync(LOG, `${new Date().toISOString()} keeper: ${m}\n`);
const run = () => {
  const out = openSync(LOG, 'a');
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', process.env.PORT || '3000'], { cwd: root, env: { ...process.env, NEXT_DIST: process.env.NEXT_DIST || '.next-app' }, stdio: ['ignore', out, out], windowsHide: true });
  note(`server ${child.pid} started`);
  child.on('exit', (code, signal) => { note(`server stopped (${code ?? signal}), starting it again`); setTimeout(run, 3000); });
};
run();
