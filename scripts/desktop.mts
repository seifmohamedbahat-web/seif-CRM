// `npm run desktop`        puts a "Seifo CRM" icon on the Desktop (Windows).
// The icon runs scripts/launch.js, which runs `... open hidden` without a terminal: it starts the CRM on this computer and opens it in its own app window.
// Edge is used because it has natural Egyptian Arabic voices; Chrome is the second choice.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { createServer as createHttp } from 'node:http';
import { connect, createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { addressOf, alwaysOn, askApp, pipeOf, readAsk, type Ask } from '../src/lib/app-window';
import { newKey } from '../src/lib/house-key';

const root = resolve(import.meta.dirname, '..');
process.chdir(root);
const PORT = Number(process.env.PORT || 3000);
const URL_ = `http://localhost:${PORT}`;
const DIST = '.next-app'; // separate from `npm run local`, so the two never overwrite each other
const nodeArgs = ['--import', 'tsx'];
const wscript = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');
const launch = ['//Nologo', '//E:JScript', resolve('scripts/launch.js'), process.execPath];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

if (process.platform !== 'win32') { console.error('The desktop icon is for Windows. On other systems use npm run local.'); process.exit(1); }

const isUp = async () => { try { const r = await fetch(`${URL_}/manifest.webmanifest`); return r.ok && (await r.text()).includes('Seifo'); } catch { return false; } };

function newest(dir: string): number {
  let t = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) t = Math.max(t, e.isDirectory() ? newest(join(dir, e.name)) : statSync(join(dir, e.name)).mtimeMs);
  return t;
}
const updated = () => {
  const id = join(DIST, 'BUILD_ID');
  return !existsSync(id) || statSync(id).mtimeMs <= Math.max(newest('src'), statSync('package.json').mtimeMs, statSync('next.config.mjs').mtimeMs);
};
const buildArgs = ['node_modules/next/dist/bin/next', 'build'];
/** Both build folders hold a generated list of the pages. A list from an older version still names pages that are gone, and that stops the build. */
const forgetOldPages = () => { for (const d of ['.next', DIST]) rmSync(join(d, 'types'), { recursive: true, force: true }); };

/** An .ico file can hold a PNG as it is, so no image tool is needed. */
function makeIcon() {
  const png = readFileSync('public/icons/icon-192.png');
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
  head[6] = 192; head[7] = 192;
  head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
  mkdirSync('.data', { recursive: true });
  const out = resolve('.data/seifo.ico');
  writeFileSync(out, Buffer.concat([head, png]));
  return out;
}
function makeShortcut(): string {
  const ps = `$w = New-Object -ComObject WScript.Shell
$s = $w.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Seifo CRM.lnk'))
$s.TargetPath = $env:SEIFO_HOST; $s.Arguments = $env:SEIFO_ARGS; $s.WorkingDirectory = $env:SEIFO_ROOT; $s.IconLocation = $env:SEIFO_ICON; $s.WindowStyle = 1; $s.Description = 'Seifo CRM'
$s.Save(); $s.FullName`;
  return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, env: { ...process.env, SEIFO_HOST: wscript, SEIFO_ARGS: launch.map((a) => (/[\s]/.test(a) ? `"${a}"` : a)).join(' '), SEIFO_ROOT: root, SEIFO_ICON: makeIcon() } }).trim();
}

if (process.argv[2] !== 'open') {
  // An open app still uses the old version. It closes first, and starts again when the new one is ready.
  const was = await askApp('stop', PORT);
  for (let i = 0; was && i < 40 && (await isUp()); i++) await sleep(500);
  if (updated()) {
    console.log('Preparing Seifo CRM…');
    forgetOldPages();
    if (spawnSync(process.execPath, buildArgs, { stdio: 'inherit', env: { ...process.env, NEXT_DIST: DIST } }).status !== 0) { console.error('The build failed. The messages above say why.'); process.exit(1); }
  }
  console.log(`✔ Icon created: ${makeShortcut()}`);
  if (was) spawn(wscript, launch, { detached: true, stdio: 'ignore' }).unref();
  process.exit(0);
}
if (process.argv[3] !== 'hidden') {
  // An icon from before this version runs node itself. Repair it and start again without the terminal.
  try { makeShortcut(); } catch { /* the CRM still opens */ }
  spawn(wscript, launch, { detached: true, stdio: 'ignore' }).unref();
  process.exit(0);
}

// ── From here on there is no terminal. Messages go to a file, and the app window says what is happening. ──
mkdirSync('.data', { recursive: true });
const LOG = resolve('.data/seifo.log');
/** Started by Windows itself: only the bar comes, not the window. */
const quiet = process.argv[4] === 'quiet';
let chrome: ReturnType<typeof spawn> | null = null;
let server: ReturnType<typeof spawn> | null = null, ready = false, closing = false, problem = '';

/** One copy at a time. A second click on the icon asks the first copy to show its window. */
const PIPE = pipeOf(PORT);
function did(a: Ask) {
  if (a.do === 'open') openWindow(a.path); else if (a.do === 'bar') { if (a.on) openBar(); } else stopAll();
}
async function first(): Promise<boolean> {
  for (let i = 0; i < 60; i++) {
    const s = createServer((c) => {
      let t = '', over = false;
      const go = () => { if (over) return; over = true; const a = readAsk(t); c.end(closing ? 'closing' : 'ok'); if (!closing && (ready || a.do === 'stop')) did(a); };
      c.on('error', () => {}).on('data', (d) => { t += d; if (t.includes('\n') || t.length > 300) go(); }); setTimeout(go, 400); // an older icon says nothing
    });
    if (await new Promise<boolean>((ok) => { s.once('error', () => ok(false)); s.listen(PIPE, () => ok(true)); })) return true;
    const answer = await new Promise<string>((ok) => { let t = ''; connect(PIPE).on('data', (d) => { t += d; }).on('error', () => ok('')).on('close', () => ok(t)); });
    if (answer === 'ok') return false;
    await sleep(500); // the first copy is closing: take over when it is gone
  }
  return false;
}
if (!(await first())) process.exit(0);

const log = openSync(LOG, 'w');
const say = (m: string) => { writeSync(log, `${m}\n`); };
process.on('uncaughtException', (e) => { say(e.stack ?? String(e)); process.exit(1); });

/** What the app window shows until the CRM answers. It has the same address, so the window goes on to the CRM by itself. */
const page = (building: boolean) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Seifo CRM</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:20px;background:#050505;color:#fff;font:15px/1.6 "Segoe UI",system-ui,sans-serif;text-align:center}img{width:96px;height:96px;border-radius:24px}h1{margin:0;font-size:20px;font-weight:600}p{margin:0;max-width:460px;color:#ffffffa6;white-space:pre-line;overflow-wrap:anywhere}</style>
<img src="/icons/icon-192.png" alt=""><h1 id="t">${building ? 'Preparing the new version' : 'Starting Seifo CRM'}</h1><p id="d">${building ? 'About two minutes. This happens once after an update.' : 'Just a few seconds.'}</p>
<script>
const look = async () => {
  try {
    const r = await fetch('/manifest.webmanifest', { cache: 'no-store' }), text = await r.text();
    if (r.ok && text.includes('Seifo')) return location.reload();
    if (text) { t.textContent = 'Seifo CRM could not start'; d.textContent = text; }
  } catch { /* not up yet */ }
  setTimeout(look, 500);
};
look();
</script></html>`;
async function waitingRoom(building: boolean) {
  let shown = () => {};
  const seen = new Promise<void>((r) => { shown = r; });
  const s = createHttp((req, res) => {
    res.setHeader('cache-control', 'no-store');
    if (req.url?.startsWith('/icons/')) { res.setHeader('content-type', 'image/png'); return res.end(readFileSync('public/icons/icon-192.png')); }
    if (req.url?.startsWith('/manifest')) { res.statusCode = 503; res.setHeader('content-type', 'text/plain; charset=utf-8'); return res.end(problem); }
    res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(page(building), () => setTimeout(shown, 250));
  });
  const ok = await new Promise<boolean>((r) => { s.once('error', () => r(false)); s.listen(PORT, 'localhost', () => r(true)); });
  return ok ? { /** The window has the page, so the address can be handed to the CRM. */ seen: () => Promise.race([seen, sleep(10_000)]), close: () => new Promise<void>((r) => { s.close(() => r()); s.closeAllConnections(); }) } : null;
}

const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean) as string[];
/** Chrome first: it hears "Hey Seif" on the computer itself. Edge opens the CRM too, but there Seifo only listens after a press. */
const browser = ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe'].flatMap((p) => pf.map((d) => join(d, p))).find((p) => existsSync(p));
const profile = resolve(browser?.endsWith('chrome.exe') ? '.data/window-chrome' : '.data/window');
/** This window belongs to the CRM alone, so its notifications are allowed from the start. An answer given later in the window itself is kept. */
function allowNotifications() {
  const file = join(profile, 'Default', 'Preferences');
  try {
    const p = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    const list = (((p.profile ??= {}).content_settings ??= {}).exceptions ??= {}).notifications ??= {};
    if (list[`${URL_},*`]) return;
    list[`${URL_},*`] = { last_modified: String((Date.now() + 11_644_473_600_000) * 1000), setting: 1 };
    mkdirSync(join(profile, 'Default'), { recursive: true });
    writeFileSync(file, JSON.stringify(p));
  } catch (e) { say(`notifications: ${(e as Error).message}`); }
}
function openWindow(path = '/dashboard', size = '') {
  // The key opens the CRM as the owner, once, so this laptop never shows a login page.
  const address = addressOf(URL_, newKey(), path);
  if (!browser) { spawn('explorer.exe', [address], { stdio: 'ignore' }).on('error', () => {}); return; }
  if (!windowOpen()) allowNotifications(); // an open window would write its own copy over this
  // Its own profile: the microphone is allowed once for this app only, and Seifo may speak without a click first.
  const p = spawn(browser, [`--app=${address}`, ...(size ? [`--window-size=${size}`] : []), `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-crash-restore-bubble', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'], { stdio: 'ignore' }); if (!chrome || chrome.exitCode !== null) chrome = p; p.on('error', (e) => say(e.message));
}
/** The bar that listens while the window is closed. */
let bars = 0;
function openBar() { if (browser && Date.now() - bars > 20_000) { bars = Date.now(); openWindow('/bar', '460,320'); } }
/** Closes the windows of this app as their X does. Everything else ends after that by itself. */
function stopAll() {
  closing = true;
  const end = (...how: string[]) => { if (chrome?.pid && chrome.exitCode === null) spawn('taskkill', [...how, '/PID', String(chrome.pid)], { stdio: 'ignore', windowsHide: true }).on('error', () => {}); };
  end(); setTimeout(() => { if (windowOpen()) end('/T', '/F'); }, 4000); // the bar is no normal window, so Windows does not hand it the friendly request
}
/** The browser keeps this file for as long as a window of this profile is open. */
const windowOpen = () => existsSync(join(profile, 'lockfile'));

const run = (args: string[]) => spawn(process.execPath, args, { stdio: ['ignore', log, log, 'ipc'], windowsHide: true, env: { ...process.env, NEXT_DIST: DIST } });
const done = (p: ReturnType<typeof spawn>) => new Promise<number>((r) => p.once('exit', (c) => r(c ?? 1)));

/** The last lines of the log, or plain words for the usual reasons. */
function reason(): string {
  const text = readFileSync(LOG, 'utf8').replace(/\x1b\[[0-9;]*m/g, '');
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|CONNECT_TIMEOUT/.test(text)) return 'The online database did not answer. Check the internet connection, close this window and open Seifo CRM again.';
  if (/password authentication failed|Tenant or user not found/i.test(text)) return 'The database password is not right any more. Run npm run online again.';
  return `${text.trim().split('\n').slice(-4).join('\n').slice(-500)}\n\nClose this window and open Seifo CRM again. All messages are in .data\\seifo.log`;
}

if (await isUp()) { if (!quiet) openWindow(); } // started somewhere else, for example with npm run local
else {
  const building = updated();
  let room = await waitingRoom(building);
  if (!room) { say(`Port ${PORT} is used by another program on this computer.`); process.exit(1); }
  if (!quiet) openWindow();
  const fail = async () => { problem = reason(); room = await waitingRoom(false); if (!room) process.exit(1); };
  if (building) forgetOldPages();
  if (building && (await done(run(buildArgs))) !== 0) problem = reason();
  else {
    if (!quiet) await room.seen();
    await room.close();
    const s = server = run([...nodeArgs, 'scripts/local.mts', '--prod']);
    s.once('exit', () => { server = null; if (!closing) void fail(); });
    for (let i = 0; i < 240 && server && !(await isUp()); i++) await sleep(250);
  }
}
ready = true;
if (alwaysOn() && (await isUp())) { if (!quiet) await sleep(4000); openBar(); }

// Closing the app window also stops the CRM that this icon started.
if (!browser) await new Promise(() => {});
for (let i = 0; i < 60 && !windowOpen(); i++) await sleep(500);
for (let gone = 0; gone < 2; gone = windowOpen() ? 0 : gone + 1) {
  await sleep(700);
  if (!windowOpen() && !closing && server && alwaysOn()) { bars = 0; openBar(); await sleep(8000); } // the bar was closed too, or the browser broke
}
closing = true;
if (server) { const over = done(server); server.send('stop'); await Promise.race([over, sleep(8000)]); server?.kill(); }
process.exit(0);
