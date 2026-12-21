// `npm run desktop`        puts a "Seifo CRM" icon on the Desktop (Windows).
// The icon runs `... open`: it starts the CRM on this computer and opens it in its own app window.
// Edge is used because it has natural Egyptian Arabic voices; Chrome is the second choice.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
process.chdir(root);
const PORT = Number(process.env.PORT || 3000);
const URL_ = `http://localhost:${PORT}`;
const DIST = '.next-app'; // separate from `npm run local`, so the two never overwrite each other
const nodeArgs = ['--import', 'tsx'];

if (process.platform !== 'win32') { console.error('The desktop icon is for Windows. On other systems use npm run local.'); process.exit(1); }

const isUp = async () => { try { return (await fetch(`${URL_}/manifest.webmanifest`)).ok && (await (await fetch(`${URL_}/manifest.webmanifest`)).text()).includes('Seifo'); } catch { return false; } };

function newest(dir: string): number {
  let t = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) t = Math.max(t, e.isDirectory() ? newest(join(dir, e.name)) : statSync(join(dir, e.name)).mtimeMs);
  return t;
}
function build() {
  const id = join(DIST, 'BUILD_ID');
  const changed = Math.max(newest('src'), statSync('package.json').mtimeMs, statSync('next.config.mjs').mtimeMs);
  if (existsSync(id) && statSync(id).mtimeMs > changed) return;
  console.log('Preparing Seifo CRM. This happens once after every update…');
  const r = spawnSync(process.execPath, ['node_modules/next/dist/bin/next', 'build'], { stdio: 'inherit', env: { ...process.env, NEXT_DIST: DIST } });
  if (r.status !== 0) throw new Error('The build failed. The messages above say why.');
}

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

if (process.argv[2] !== 'open') {
  build();
  const ps = `$w = New-Object -ComObject WScript.Shell
$s = $w.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Seifo CRM.lnk'))
$s.TargetPath = $env:SEIFO_NODE; $s.Arguments = $env:SEIFO_ARGS; $s.WorkingDirectory = $env:SEIFO_ROOT; $s.IconLocation = $env:SEIFO_ICON; $s.WindowStyle = 7; $s.Description = 'Seifo CRM'
$s.Save(); $s.FullName`;
  const path = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', env: { ...process.env, SEIFO_NODE: process.execPath, SEIFO_ARGS: `${nodeArgs.join(' ')} scripts/desktop.mts open`, SEIFO_ROOT: root, SEIFO_ICON: makeIcon() } }).trim();
  console.log(`✔ Icon created: ${path}`);
  process.exit(0);
}

process.title = 'Seifo CRM (closing this window stops it)';
let server: ReturnType<typeof spawn> | null = null;
if (!(await isUp())) {
  build();
  server = spawn(process.execPath, [...nodeArgs, 'scripts/local.mts', '--prod'], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: { ...process.env, NEXT_DIST: DIST } });
  server.on('exit', (c) => process.exit(c ?? 0));
  for (let i = 0; i < 120 && !(await isUp()); i++) await new Promise((r) => setTimeout(r, 500));
}

const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean) as string[];
const browser = ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe'].flatMap((p) => pf.map((d) => join(d, p))).find((p) => existsSync(p));
if (!browser) { console.log(`Open ${URL_} in your browser.`); }
else {
  const opened = Date.now();
  // Its own profile: the microphone is allowed once for this app only, and Seifo may speak without a click first.
  const win = spawn(browser, [`--app=${URL_}/window.html`, `--user-data-dir=${resolve('.data/window')}`, '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'], { stdio: 'ignore' });
  // Closing the app window also stops the CRM that this icon started. A very quick exit means the window was handed to a browser that is already open.
  win.on('exit', () => { if (Date.now() - opened < 10_000) { if (!server) process.exit(0); return; } if (server) server.send('stop'); setTimeout(() => process.exit(0), 5000).unref(); if (!server) process.exit(0); });
}
