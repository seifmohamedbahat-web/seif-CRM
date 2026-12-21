// Finds the owner's videos on this computer and measures them with ffmpeg. Files are only read, never changed.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, extname, join } from 'node:path';
import { ownPath, walkOwn } from './computer';
import { isLocal } from './local';

export const VIDEO = /\.(mp4|mov|m4v|webm|mkv|avi)$/i;
export const MIME: Record<string, string> = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo' };
export type VideoFile = { name: string; path: string; size: number; modified: string };

export function assertVideos() {
  if (!isLocal()) throw new Error('Videos are read from your own computer. Open Seifo CRM from its desktop icon for this.');
}

/** Arabic letters are often typed in more than one way, so names are compared in one plain form. */
const plain = (s: string) => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Newest first. With a name, only files whose name holds every word of it. */
export function findVideos(name = '', limit = 20): VideoFile[] {
  assertVideos();
  const words = plain(name.replace(VIDEO, '')).split(' ').filter(Boolean);
  const out: VideoFile[] = [], stop = Date.now() + 6000;
  walkOwn(4, (p, dir) => {
    if (!dir && VIDEO.test(p)) { const n = plain(basename(p, extname(p))); if (words.every((w) => n.includes(w))) try { const s = statSync(p); out.push({ name: basename(p), path: p, size: s.size, modified: s.mtime.toISOString() }); } catch { /* gone or locked */ } }
    return Date.now() < stop;
  });
  return out.sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, limit);
}

/** A name or a full path → one real file. Several matches are an error that lists them, so the agent asks instead of guessing. */
export function pickVideo(ref: string): string {
  assertVideos();
  if (/[\\/]/.test(ref)) { const p = ownPath(ref); if (!VIDEO.test(p)) throw new Error('That is not a video file'); return p; }
  const hits = findVideos(ref, 6), exact = hits.filter((h) => h.name.toLowerCase() === ref.trim().toLowerCase());
  if (exact.length === 1) return ownPath(exact[0].path);
  if (!hits.length) throw new Error(`No video called "${ref}" in Downloads, Desktop, Documents, Pictures or Videos`);
  if (hits.length > 1) throw new Error(`More than one video matches "${ref}": ${hits.map((h) => h.name).join(', ')}. Say which one.`);
  return ownPath(hits[0].path);
}

export function findTool(name: 'ffmpeg' | 'ffprobe'): string | null {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const spots = (process.env.PATH ?? '').split(delimiter).filter(Boolean).map((d) => join(d, exe));
  const winget = join(process.env.LOCALAPPDATA ?? homedir(), 'Microsoft', 'WinGet');
  spots.push(join(winget, 'Links', exe));
  try { for (const p of readdirSync(join(winget, 'Packages'))) if (/ffmpeg/i.test(p)) for (const v of readdirSync(join(winget, 'Packages', p))) spots.push(join(winget, 'Packages', p, v, 'bin', exe)); } catch { /* winget not used */ }
  return spots.find((p) => existsSync(p)) ?? null;
}

function run(tool: 'ffmpeg' | 'ffprobe', args: string[], ms = 120_000): Promise<{ out: string; err: string }> {
  const exe = findTool(tool);
  if (!exe) throw new Error('ffmpeg is not installed. Run "winget install Gyan.FFmpeg" once, then open Seifo CRM again.');
  return new Promise((ok, no) => {
    const p = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const t = setTimeout(() => { p.kill(); no(new Error('Reading the video took too long')); }, ms);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err = (err + d).slice(-400_000); });
    p.once('error', (e) => { clearTimeout(t); no(e); });
    p.once('close', (c) => { clearTimeout(t); c === 0 ? ok({ out, err }) : no(new Error(`This file could not be read as a video. ${(err.trim().split('\n').at(-1) ?? '').split(': ').at(-1)}`.trim())); });
  });
}

export type Facts = { seconds: number; width: number; height: number; fps: number; size: number; codec: string; audio: boolean; loudness: number | null; cuts: number; firstCut: number | null; };

export async function measure(path: string): Promise<Facts> {
  const { out } = await run('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path], 30_000);
  const j = JSON.parse(out) as { format?: { duration?: string }; streams?: { codec_type: string; codec_name: string; width?: number; height?: number; avg_frame_rate?: string; tags?: { rotate?: string }; side_data_list?: { rotation?: number }[] }[] };
  const v = j.streams?.find((s) => s.codec_type === 'video'), audio = !!j.streams?.some((s) => s.codec_type === 'audio');
  if (!v?.width || !v.height) throw new Error('This file has no picture');
  const turn = Math.abs(v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? Number(v.tags?.rotate ?? 0)) % 180 === 90; // phones store upright video sideways
  const [a, b] = (v.avg_frame_rate ?? '0/1').split('/').map(Number);
  // One pass over the first three minutes: where the picture changes, and how loud it is.
  const scan = await run('ffmpeg', ['-hide_banner', '-nostats', '-t', '180', '-i', path, '-vf', "scale=320:-2,select='gt(scene,0.3)',showinfo", ...(audio ? ['-af', 'ebur128'] : ['-an']), '-f', 'null', '-']);
  const cuts = [...scan.err.matchAll(/Parsed_showinfo.*?pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
  const loud = [...scan.err.matchAll(/\bI:\s+(-?[\d.]+) LUFS/g)].at(-1);
  return {
    seconds: Math.round(Number(j.format?.duration ?? 0) * 10) / 10, width: turn ? v.height : v.width, height: turn ? v.width : v.height, fps: b ? Math.round(a / b) : 0,
    size: statSync(path).size, codec: v.codec_name, audio, loudness: loud ? Number(loud[1]) : null, cuts: cuts.length, firstCut: cuts[0] ?? null,
  };
}

/** Small pictures from the video: every second of the opening, then spread over the rest. */
export async function frames(path: string, seconds: number): Promise<{ at: number; jpeg: string }[]> {
  const last = Math.max(0, seconds - 0.3);
  const times = [...new Set([0, 1, 2, 3, ...Array.from({ length: 8 }, (_, i) => 3 + ((last - 3) * (i + 1)) / 8)].filter((t) => t <= last).map((t) => Math.round(t * 10) / 10))];
  const dir = mkdtempSync(join(tmpdir(), 'seifo-frames-'));
  try {
    const got = await Promise.all(times.map(async (at, i) => {
      const f = join(dir, `${i}.jpg`);
      await run('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', path, '-frames:v', '1', '-vf', "scale='if(gt(iw,ih),768,-2)':'if(gt(iw,ih),-2,768)'", '-q:v', '5', '-y', f], 30_000);
      return existsSync(f) ? { at, jpeg: readFileSync(f).toString('base64') } : null;
    }));
    return got.filter((x) => x !== null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export type Check = { ok: boolean; text: string };
/** Plain rules that need no AI: what the platforms accept and what usually hurts a short video. */
export function checks(f: Facts): Check[] {
  const ratio = f.width / f.height, tall = ratio < 0.65, mins = f.seconds >= 60 ? `${Math.floor(f.seconds / 60)}:${String(Math.round(f.seconds % 60)).padStart(2, '0')} min` : `${f.seconds} s`;
  return [
    { ok: tall, text: tall ? `Vertical ${f.width}×${f.height}, fills the phone screen` : `${f.width}×${f.height} is not vertical 9:16. Reels, TikTok and Shorts will show bars or crop it` },
    { ok: Math.min(f.width, f.height) >= 720, text: Math.min(f.width, f.height) >= 1080 ? 'Full HD or better' : Math.min(f.width, f.height) >= 720 ? 'HD. 1080×1920 looks sharper' : 'Low resolution. Export at 1080×1920' },
    { ok: f.seconds >= 3 && f.seconds <= 90, text: f.seconds > 90 ? `${mins}. Facebook Reels take up to 90 s; most people leave a long short-form video early` : f.seconds < 3 ? `${mins} is too short to post as a Reel` : `${mins}, fits Reels, TikTok and Shorts` },
    { ok: f.audio && (f.loudness ?? -99) > -24, text: !f.audio ? 'No sound at all' : f.loudness === null ? 'The sound level could not be measured' : f.loudness <= -24 ? `The sound is quiet (${f.loudness} LUFS). Around -14 is normal for social media` : `Sound level is fine (${f.loudness} LUFS)` },
    { ok: f.firstCut !== null && f.firstCut <= 3.5, text: f.firstCut !== null && f.firstCut <= 3.5 ? `First cut at ${f.firstCut.toFixed(1)} s, ${f.cuts} in total` : f.cuts ? `The picture does not change until ${f.firstCut!.toFixed(1)} s. An earlier cut helps the opening` : 'One shot with no cuts. Add a cut, zoom or text in the first 3 seconds' },
  ];
}
