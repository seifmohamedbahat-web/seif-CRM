// Your own TikTok account through TikTok's official API: reads your videos and their numbers, and puts a new video in your TikTok inbox.
// TikTok lets an unreviewed app send drafts only, so the last tap (caption and Post) happens in the TikTok app.
import { createHash } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { appUrl, env, has } from '../env';
import { look, sql } from '../db';
import { decrypt, encrypt } from '../crypto';
import { isLocal } from '../local';
import { jfetch } from './http';

const API = 'https://open.tiktokapis.com/v2';
export const tiktokConfigured = () => has('TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET');
export const tiktokRedirect = () => `${appUrl()}/api/tiktok/callback`;
const SCOPE = 'user.info.basic,user.info.profile,user.info.stats,video.list,video.upload';
type Meta = { name: string; username?: string };
type Tokens = { access: string; refresh: string; until: number };

/** Apps on a computer (localhost) must use PKCE, with the hash written in hex. */
export const authUrl = (state: string, verifier: string) =>
  'https://www.tiktok.com/v2/auth/authorize/?' + new URLSearchParams({ client_key: env('TIKTOK_CLIENT_KEY'), response_type: 'code', scope: SCOPE, redirect_uri: tiktokRedirect(), state,
    ...(isLocal() ? { code_challenge: createHash('sha256').update(verifier).digest('hex'), code_challenge_method: 'S256' } : {}) });

async function token(params: Record<string, string>): Promise<Tokens> {
  const j = await jfetch<{ access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string }>(`${API}/oauth/token/`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_key: env('TIKTOK_CLIENT_KEY'), client_secret: env('TIKTOK_CLIENT_SECRET'), ...params }) });
  if (!j.access_token || !j.refresh_token) throw new Error(`TikTok: ${j.error_description || j.error || 'sign-in failed'}`);
  return { access: j.access_token, refresh: j.refresh_token, until: Date.now() + (j.expires_in ?? 3600) * 1000 - 60_000 };
}
async function api<T>(access: string, path: string, body?: unknown): Promise<T> {
  const j = await jfetch<{ data: T; error?: { code: string; message: string } }>(`${API}${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${access}`, ...(body ? { 'content-type': 'application/json; charset=UTF-8' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (j.error && j.error.code !== 'ok') throw new Error(`TikTok: ${j.error.message || j.error.code}`);
  return j.data;
}
type User = { display_name: string; username?: string; follower_count?: number; likes_count?: number; video_count?: number };
const me = (access: string) => api<{ user: User }>(access, '/user/info/?fields=open_id,display_name,username,follower_count,likes_count,video_count').then((d) => d.user);

export async function exchangeCode(code: string, verifier: string) {
  const t = await token({ code, grant_type: 'authorization_code', redirect_uri: tiktokRedirect(), ...(isLocal() ? { code_verifier: verifier } : {}) });
  const u = await me(t.access), meta: Meta = { name: u.display_name, username: u.username };
  await sql`insert into integrations (provider, secret, meta, status, last_error) values ('tiktok', ${encrypt(JSON.stringify(t))}, ${sql.json(meta)}, 'connected', null)
    on conflict (provider) do update set secret = excluded.secret, meta = excluded.meta, status = 'connected', last_error = null, updated_at = now()`;
  return u.display_name;
}
export async function tiktokStatus(): Promise<{ connected: boolean } & Partial<Meta>> {
  const [r] = await look`select meta, status from integrations where provider = 'tiktok'`;
  return r?.status === 'connected' ? { connected: true, ...(r.meta as Meta) } : { connected: false };
}
async function access(): Promise<string> {
  const [r] = await sql`select secret from integrations where provider = 'tiktok' and status = 'connected'`;
  if (!r?.secret) throw new Error('TikTok is not connected (Settings → Connectors).');
  let t = JSON.parse(decrypt(r.secret)) as Tokens;
  if (t.until > Date.now()) return t.access;
  t = await token({ grant_type: 'refresh_token', refresh_token: t.refresh }); // TikTok may hand back a new refresh token, so both are saved
  await sql`update integrations set secret = ${encrypt(JSON.stringify(t))}, updated_at = now() where provider = 'tiktok'`;
  return t.access;
}

export async function tiktokStats() {
  const u = await me(await access());
  return { followers: u.follower_count ?? null, posts: u.video_count ?? null, reach: null };
}
export type TikTokVideo = { id: string; title?: string; video_description?: string; create_time: number; duration?: number; share_url?: string; view_count?: number; like_count?: number; comment_count?: number; share_count?: number };
export async function tiktokVideos(max = 60): Promise<TikTokVideo[]> {
  const a = await access(), out: TikTokVideo[] = [];
  let cursor: number | undefined;
  for (;;) {
    const d = await api<{ videos?: TikTokVideo[]; cursor: number; has_more: boolean }>(a, '/video/list/?fields=id,title,video_description,create_time,duration,share_url,view_count,like_count,comment_count,share_count', { max_count: 20, ...(cursor ? { cursor } : {}) });
    out.push(...(d.videos ?? [])); cursor = d.cursor;
    if (!d.has_more || out.length >= max) return out.slice(0, max);
  }
}

/** Pieces of 10 MB; whatever is left over goes with the last one, as TikTok asks. */
export function pieces(size: number, piece = 10_000_000): { from: number; to: number }[] {
  const n = Math.max(1, Math.floor(size / piece));
  return Array.from({ length: n }, (_, i) => ({ from: i * piece, to: i === n - 1 ? size : (i + 1) * piece }));
}
export async function sendToInbox(path: string, mime: string) {
  const file = await openAsBlob(path), parts = pieces(file.size);
  const d = await api<{ publish_id: string; upload_url: string }>(await access(), '/post/publish/inbox/video/init/', { source_info: { source: 'FILE_UPLOAD', video_size: file.size, chunk_size: parts.length === 1 ? file.size : 10_000_000, total_chunk_count: parts.length } });
  for (const p of parts) {
    const r = await fetch(d.upload_url, { method: 'PUT', headers: { 'content-type': mime, 'content-range': `bytes ${p.from}-${p.to - 1}/${file.size}` }, body: file.slice(p.from, p.to) });
    if (!r.ok) throw new Error(`TikTok did not take the video (${r.status})`);
  }
  return { id: d.publish_id };
}
