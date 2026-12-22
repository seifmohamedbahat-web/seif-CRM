// "Jarvis" actions on the owner's own computer. Only when the CRM runs locally, only for the owner, only from a fixed list.
// Nothing here goes through a shell with text from the model, and nothing shuts down. The mouse and the keyboard are in agents/on-screen.ts, files in own-files.ts.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, extname, join, resolve, sep } from 'node:path';
import { hands } from './hands';
import { isLocal } from './local';
import { getSettings } from './settings';

export async function assertComputer() {
  if (!isLocal()) throw new Error('Computer control works only when the CRM runs on your own computer.');
  if (process.platform !== 'win32') throw new Error('Computer control is built for Windows.');
  if (!(await getSettings()).computer.enabled) throw new Error('Computer control is turned off in Settings → AI and voice.');
}

const launch = (exe: string, args: string[]) => new Promise<void>((ok, no) => {
  const p = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false });
  p.once('error', no).once('spawn', () => { p.unref(); ok(); });
});
const explorer = join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe');

const FIXED: Record<string, [string, string[]]> = { explorer: [explorer, []], files: [explorer, []], notepad: ['notepad.exe', []], calculator: ['calc.exe', []] };
export const ROOTS = () => ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Videos', 'Seifo Sites'].flatMap((d) => [join(homedir(), d), join(homedir(), 'OneDrive', d)]).filter((p) => existsSync(p));

function walk(dir: string, depth: number, hit: (path: string, isDir: boolean) => boolean): boolean {
  let list; try { list = readdirSync(dir, { withFileTypes: true }); } catch { return true; }
  for (const e of list) {
    if (e.name.startsWith('.') || e.name === 'node_modules' || e.isSymbolicLink()) continue;
    const p = join(dir, e.name);
    if (!hit(p, e.isDirectory())) return false;
    if (e.isDirectory() && depth > 0 && !walk(p, depth - 1, hit)) return false;
  }
  return true;
}

/** Visits the owner's own folders until `hit` returns false. */
export const walkOwn = (depth: number, hit: (path: string, isDir: boolean) => boolean) => { for (const r of ROOTS()) if (!walk(r, depth, hit)) return; };

/** Every app in the Start menu, by name. Uninstallers and setup tools are left out. */
export function startMenuApps(): { name: string; path: string }[] {
  const out: { name: string; path: string }[] = [];
  for (const base of [process.env.ProgramData, process.env.APPDATA]) if (base) walk(join(base, 'Microsoft', 'Windows', 'Start Menu', 'Programs'), 3, (p) => {
    if (/\.(lnk|appref-ms)$/i.test(p) && !/uninstall|remove|setup|repair|reset|safe mode/i.test(basename(p))) out.push({ name: basename(p, extname(p)), path: p });
    return true;
  });
  return out;
}
export function matchApp(name: string, apps: { name: string; path: string }[]) {
  const n = name.toLowerCase().replace(/^(vs ?code|vscode)$/, 'visual studio code').trim();
  const score = (a: string) => (a === n ? 0 : a.startsWith(n) ? 1 : a.includes(n) ? 2 : 9);
  return apps.map((a) => ({ a, s: score(a.name.toLowerCase()) })).filter((x) => x.s < 9).sort((x, y) => x.s - y.s || x.a.name.length - y.a.name.length)[0]?.a ?? null;
}
/** What people call an app and is a website on most laptops. */
const SITES: Record<string, string> = { youtube: 'www.youtube.com', gmail: 'mail.google.com', 'google drive': 'drive.google.com', 'google calendar': 'calendar.google.com', 'google docs': 'docs.google.com', 'google sheets': 'sheets.google.com', 'google meet': 'meet.google.com', facebook: 'www.facebook.com', instagram: 'www.instagram.com', whatsapp: 'web.whatsapp.com', linkedin: 'www.linkedin.com', github: 'github.com', canva: 'www.canva.com', chatgpt: 'chatgpt.com', upwork: 'www.upwork.com', fiverr: 'www.fiverr.com', vercel: 'vercel.com', supabase: 'supabase.com', shopify: 'admin.shopify.com' };
export const siteOf = (name: string) => { const s = SITES[name.toLowerCase().trim()]; return s ? `https://${s}/` : null; };
export async function openApp(name: string) {
  const fixed = FIXED[name.toLowerCase().trim()];
  if (fixed) { await launch(...fixed); return { opened: name }; }
  const apps = startMenuApps();
  const app = matchApp(name, apps);
  const site = siteOf(name);
  if (!app && site) return openSite(site);
  if (!app) throw new Error(`No app called "${name}" in the Start menu`);
  await launch(explorer, [app.path]);
  return { opened: app.name };
}

const KNOWN = /(^|\.)(google\.com|youtube\.com|github\.com|vercel\.com|supabase\.com|shopify\.com|linkedin\.com|instagram\.com|facebook\.com|namecheap\.com|upwork\.com|fiverr\.com|claude\.ai|chatgpt\.com|openai\.com|canva\.com|figma\.com|notion\.so|whatsapp\.com|apify\.com|elevenlabs\.io)$/i;
export const parseSite = (url: string) => {
  const scheme = /^[a-z][\w+.-]*:(?!\d)/i.test(url); // "localhost:3000" has a port, not a scheme
  const u = new URL(scheme ? url : `https://${url}`);
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error('Only http and https pages');
  return u;
};
/** Well-known sites open straight away. Anything else, or an address carrying extra data, waits for Confirm. */
export const isKnownSite = (url: string) => { try { const u = parseSite(url); return KNOWN.test(u.hostname) && !u.search && !u.hash && u.pathname.length < 80; } catch { return true; } };
export async function openSite(url: string) { const u = parseSite(url); await launch('rundll32.exe', ['url.dll,FileProtocolHandler', u.href]); return { opened: u.href }; }

export function findFiles(query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) throw new Error('Say what to look for');
  const out: { path: string; folder: boolean; fits: number }[] = [];
  const stop = Date.now() + 8000;
  for (const r of ROOTS()) walk(r, 5, (p, folder) => { const n = basename(p).toLowerCase(), fits = words.filter((w) => n.includes(w)).length; if (fits) out.push({ path: p, folder, fits }); return out.length < 3000 && Date.now() < stop; });
  return out.sort((a, b) => b.fits - a.fits).slice(0, 25).map(({ path, folder }) => ({ path, folder }));
}
export const RUNS_CODE = /\.(exe|msi|msix|bat|cmd|com|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|scr|reg|lnk|url|jar|py|pyw|sh|cpl|msc|inf|appref-ms|scf|chm|dll|iso|img)$/i;
/** A real path inside the owner's own folders. */
export function ownPath(p: string): string {
  if (!existsSync(p)) throw new Error('That file or folder does not exist');
  const full = realpathSync(resolve(p));
  if (!ROOTS().some((r) => full === realpathSync(r) || full.startsWith(realpathSync(r) + sep))) throw new Error('Only Desktop, Documents, Downloads, Pictures, Videos and Seifo Sites are allowed');
  return full;
}
export async function openPath(p: string) {
  const full = ownPath(p);
  if (RUNS_CODE.test(full)) throw new Error('That file would run a program, so it is not opened from here');
  await launch(explorer, [full]);
  return { opened: full };
}

const KEYS: Record<string, number> = { mute: 173, volume_down: 174, volume_up: 175, next: 176, previous: 177, play_pause: 179 };
export async function control(action: string, level?: number) {
  if (action === 'lock') { await launch('rundll32.exe', ['user32.dll,LockWorkStation']); return { done: action }; }
  if (action === 'brightness_up' || action === 'brightness_down') return hands('brightness', { by: action === 'brightness_up' ? 20 : -20 });
  if (action === 'volume' && typeof level === 'number') { // Windows moves two steps per press, so first to silence and then up
    await hands('keys', { vk: [KEYS.volume_down], times: 50 }); const up = Math.round(Math.max(0, Math.min(100, level)) / 2); if (up) await hands('keys', { vk: [KEYS.volume_up], times: up });
    return { done: `volume ${up * 2}%` };
  }
  const key = KEYS[action];
  if (!key) throw new Error(`Use one of: ${Object.keys(KEYS).join(', ')}, volume with a level, brightness_up, brightness_down, lock`);
  await hands('keys', { vk: [key], times: action.startsWith('volume') ? 5 : 1 });
  return { done: action };
}
