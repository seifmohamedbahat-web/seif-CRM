// What the "Seifo CRM" icon runs: makes sure the CRM server is open, then opens the app window.
//   node scripts/open.mjs               server (if it is not open) and the app window
//   node scripts/open.mjs --server-only at sign-in: only makes sure the server is open
// The server is kept by scripts/keep.mjs, which has no window, so it stays open when this window or the app window is closed.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = process.env.PORT || '3000', ADDRESS = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const up = async () => { try { return (await fetch(`http://127.0.0.1:${PORT}/login`, { signal: AbortSignal.timeout(3000) })).status < 500; } catch { return false; } };

if (!(await up())) {
  spawn(process.execPath, [join(root, 'scripts', 'keep.mjs')], { cwd: root, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  for (let i = 0; i < 90 && !(await up()); i++) await sleep(1000);
}
if (!(await up())) {
  spawn('notepad.exe', [join(root, '.data', 'server.log')], { detached: true, stdio: 'ignore' }).unref(); // what the server said when it could not start
  process.exit(1);
}
if (process.argv.includes('--server-only')) process.exit(0);

const pf = [process.env['ProgramFiles'], process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
const find = (...rel) => pf.flatMap((d) => rel.map((r) => join(d, r))).find((p) => existsSync(p));
const chrome = find('Google\\Chrome\\Application\\chrome.exe'), edge = find('Microsoft\\Edge\\Application\\msedge.exe');
const browser = chrome ?? edge;
if (!browser) { spawn('cmd', ['/c', 'start', '', ADDRESS], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); process.exit(0); }
// The same profile the app window always had, so you stay signed in.
const profile = join(root, '.data', chrome ? 'window-chrome' : 'window');
spawn(browser, [`--app=${ADDRESS}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check'], { detached: true, stdio: 'ignore' }).unref();
process.exit(0);
