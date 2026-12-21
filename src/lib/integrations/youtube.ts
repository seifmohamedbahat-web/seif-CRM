// Your YouTube channel, through the same Google sign-in as Calendar and Gmail.
import { openAsBlob } from 'node:fs';
import { accessToken } from './google';
import { jfetch } from './http';

const API = 'https://www.googleapis.com/youtube/v3';
const get = async <T>(path: string, q: Record<string, string>) => jfetch<T>(`${API}/${path}?${new URLSearchParams(q)}`, { headers: { authorization: `Bearer ${await accessToken()}` } });

type Channel = { id: string; snippet: { title: string }; statistics: { subscriberCount?: string; viewCount?: string; videoCount?: string }; contentDetails: { relatedPlaylists: { uploads: string } } };
/** Null when this Google account has no channel. */
export async function channel(): Promise<Channel | null> {
  return (await get<{ items?: Channel[] }>('channels', { part: 'snippet,statistics,contentDetails', mine: 'true' })).items?.[0] ?? null;
}
export async function youtubeStats() {
  const c = await channel();
  return c && { followers: Number(c.statistics.subscriberCount ?? 0), posts: Number(c.statistics.videoCount ?? 0), reach: null };
}

/** "PT1M5S" → 65 */
export const isoSeconds = (d: string) => { const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(d); return m ? Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0) : null; };
export type YtVideo = { id: string; snippet: { title: string; publishedAt: string }; contentDetails: { duration: string }; statistics: { viewCount?: string; likeCount?: string; commentCount?: string } };
export async function youtubeVideos(): Promise<YtVideo[]> {
  const c = await channel();
  if (!c) return [];
  const list = await get<{ items: { contentDetails: { videoId: string } }[] }>('playlistItems', { part: 'contentDetails', playlistId: c.contentDetails.relatedPlaylists.uploads, maxResults: '50' }).catch((e) => { if (/^404/.test(String(e?.message))) return { items: [] }; throw e; }); // an empty channel has no uploads list yet
  if (!list.items.length) return [];
  return (await get<{ items: YtVideo[] }>('videos', { part: 'snippet,contentDetails,statistics', id: list.items.map((i) => i.contentDetails.videoId).join(',') })).items;
}

export async function uploadVideo(path: string, mime: string, v: { title: string; description: string }) {
  const file = await openAsBlob(path), auth = `Bearer ${await accessToken()}`;
  const clean = (s: string, n: number) => s.replace(/[<>]/g, '').slice(0, n); // YouTube refuses angle brackets
  const start = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST', headers: { authorization: auth, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-length': String(file.size), 'x-upload-content-type': mime },
    body: JSON.stringify({ snippet: { title: clean(v.title, 100) || 'Video', description: clean(v.description, 4900) }, status: { privacyStatus: 'public' } }),
  });
  const to = start.headers.get('location');
  if (!start.ok || !to) throw new Error(`YouTube: ${start.status} ${(await start.text()).slice(0, 300)}`);
  const r = await jfetch<{ id: string; status?: { privacyStatus?: string } }>(to, { method: 'PUT', headers: { authorization: auth, 'content-type': mime }, body: file, timeoutMs: 30 * 60_000 });
  return { id: r.id, url: `https://youtu.be/${r.id}`, privacy: r.status?.privacyStatus ?? 'public' };
}
