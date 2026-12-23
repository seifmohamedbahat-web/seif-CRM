// Downloads a video into the owner's Downloads folder with yt-dlp, a free open program. It is loaded once from its own GitHub page and checked against the list of checksums there.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { assertComputer, ROOTS } from './computer';
import { notify } from './notify';
import { errMsg } from './util';

const KNOWN = /(^|\.)(youtube\.com|youtu\.be|instagram\.com|facebook\.com|fb\.watch|tiktok\.com|x\.com|twitter\.com|vimeo\.com|pinterest\.com|linkedin\.com|dailymotion\.com)$/i;
const INSIDE = /^(localhost|.*\.local|.*\.localhost|0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)/i;
/** An address, or words: then the first video that YouTube finds. */
export function whatToLoad(video: string): string {
  const v = video.trim();
  if (!v) throw new Error('Which video? Give its address or its name');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return `ytsearch1:${v.slice(0, 200)}`;
  const u = URL.canParse(v) ? new URL(v) : null;
  if (!u || !/^https?:$/.test(u.protocol) || INSIDE.test(u.hostname) || u.username) throw new Error('That is not the address of a video on the internet');
  return u.href;
}
export const strangeSite = (video: string) => { try { const w = whatToLoad(video); if (w.startsWith('ytsearch1:')) return null; const h = new URL(w).hostname; return KNOWN.test(h) ? null : h; } catch { return null; } };
export const videoArgs = (what: string, folder: string, soundOnly: boolean) => [
  '--ignore-config', '--compat-options', 'no-certifi', // trust what Windows trusts, like the browser does: an antivirus that looks into the traffic brings its own certificate
  '--no-playlist', '--no-mtime', '--windows-filenames', '--max-filesize', '3G', '--socket-timeout', '30', '--js-runtimes', `node:${process.execPath}`,
  ...(soundOnly ? ['-x', '--audio-format', 'mp3'] : ['-f', 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080]/bv*+ba/b', '--merge-output-format', 'mp4']),
  '-P', folder, '-o', '%(title).80s [%(id)s].%(ext)s', '--print', 'after_move:filepath', '--no-simulate', '--no-progress', '--', what];

const FROM = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/', PROGRAM = () => resolve('.data/tools/yt-dlp.exe');
async function program(): Promise<string> {
  const file = PROGRAM();
  if (existsSync(file)) return file;
  // GitHub often does not answer the first time from here, so it is asked three times.
  const ask = async (u: string, again = 2): Promise<Response> => { try { return await fetch(u, { signal: AbortSignal.timeout(240_000) }); } catch (e) { if (!again) throw e; return ask(u, again - 1); } };
  const load = async (n: string) => { const r = await ask(FROM + n); if (!r.ok) throw new Error('The download program could not be loaded. Check the internet and try again'); return Buffer.from(await r.arrayBuffer()); };
  const [exe, sums] = await Promise.all([load('yt-dlp.exe'), load('SHA2-256SUMS')]);
  if (!sums.toString('utf8').split('\n').some((l) => l.trim() === `${createHash('sha256').update(exe).digest('hex')}  yt-dlp.exe`)) throw new Error('The download program did not arrive in one piece, so it was not used. Try again');
  mkdirSync(dirname(file), { recursive: true }); writeFileSync(`${file}.new`, exe); renameSync(`${file}.new`, file);
  return file;
}
const run = (file: string, args: string[], ms: number) => new Promise<string>((ok, no) => execFile(file, args, { windowsHide: true, timeout: ms, maxBuffer: 4e6, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }, (e, out, err) => (e ? no(new Error(/ERROR: (?:\[[^\]]+\] )?(.*)/.exec(err)?.[1]?.slice(0, 200) || 'The video could not be downloaded')) : ok(out))));
/** One video into a folder of the CRM itself, for Seifo to watch. Not for the owner's Downloads. */
export async function fetchVideoTo(video: string, folder: string): Promise<string> {
  const what = whatToLoad(video), exe = await program();
  mkdirSync(folder, { recursive: true });
  const out = await run(exe, videoArgs(what, folder, false), 600_000);
  const path = out.trim().split(/\r?\n/).at(-1);
  if (!path || !existsSync(path)) throw new Error('No video was found there');
  return path;
}
export async function downloadNow(video: string, soundOnly = false): Promise<string> {
  const what = whatToLoad(video), folder = ROOTS().find((d) => basename(d) === 'Downloads') ?? join(homedir(), 'Downloads'), exe = await program(), args = videoArgs(what, folder, soundOnly);
  const out = await run(exe, args, 1_500_000).catch(async (e) => { await run(exe, ['-U'], 120_000).catch(() => {}); return run(exe, args, 1_500_000).catch(() => { throw e; }); }); // websites change, and its newest version knows them again
  const path = out.trim().split(/\r?\n/).at(-1);
  if (!path || !existsSync(path)) throw new Error('No video was found there');
  return path;
}
/** Starts it and comes back at once. A notification says when the file is there. */
export async function downloadVideo(video: string, soundOnly: boolean) {
  await assertComputer(); whatToLoad(video);
  const work = downloadNow(video, soundOnly).then(async (path) => { await notify({ kind: 'agent', title: 'Your download is ready', body: `${basename(path)}, in Downloads`, href: '/content', personal: true }); return { done: true, file: basename(path), path }; });
  const failed = work.catch(async (e) => { await notify({ kind: 'agent', title: 'The download failed', body: errMsg(e), personal: true }); throw e; }); failed.catch(() => {});
  return Promise.race([failed, new Promise((r) => setTimeout(() => r({ started: true, note: 'It is downloading into Downloads. A notification says when it is there.' }), 6000))]);
}
