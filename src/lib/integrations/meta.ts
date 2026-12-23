import { env } from '../env';
import { look, sql } from '../db';
import { decrypt, encrypt } from '../crypto';
import { openAsBlob } from 'node:fs';
import { jfetch } from './http';

export const G = process.env.META_GRAPH_BASE || 'https://graph.facebook.com/v27.0';

export type MetaCreds = { token: string; igUserId: string; pageId: string; pageName?: string; igUsername?: string; source: 'env' | 'wizard' };

/** Env vars win (power users); otherwise the token saved by the in-app Connect wizard (encrypted in the DB). */
export async function creds(): Promise<MetaCreds | null> {
  if (env('META_ACCESS_TOKEN')) return { token: env('META_ACCESS_TOKEN'), igUserId: env('META_IG_USER_ID'), pageId: env('META_PAGE_ID'), source: 'env' };
  const [r] = await look`select secret, meta from integrations where provider = 'meta' and status = 'connected'`;
  if (!r?.secret) return null;
  const m = r.meta as { pageId: string; igUserId: string; pageName?: string; igUsername?: string };
  return { token: decrypt(r.secret), igUserId: m.igUserId ?? '', pageId: m.pageId ?? '', pageName: m.pageName, igUsername: m.igUsername, source: 'wizard' };
}
export const metaConfigured = async () => !!(await creds());
const need = async () => { const c = await creds(); if (!c) throw new Error('Meta is not connected (Settings → Connectors).'); return c; };

/**
 * One-paste connect: takes a short-lived user token from the Graph API Explorer, swaps it for a long-lived one,
 * then reads your Pages and takes the Page token (a Page token derived from a long-lived user token does not expire)
 * plus the linked Instagram Business account id.
 */
export async function connectWizard(appId: string, appSecret: string, shortToken: string) {
  const ex = await jfetch<{ access_token: string }>(`${G}/oauth/access_token?` + new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: shortToken }));
  const pages = await jfetch<{ data: { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username?: string } }[] }>(
    `${G}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=50&access_token=${ex.access_token}`);
  if (!pages.data.length) throw new Error('No Facebook Pages found for this token. Make sure you ticked your Page in the permission dialog and have pages_show_list.');
  const page = pages.data.find((p) => p.instagram_business_account) ?? pages.data[0];
  const meta = { pageId: page.id, pageName: page.name, igUserId: page.instagram_business_account?.id ?? '', igUsername: page.instagram_business_account?.username ?? '', connectedAt: new Date().toISOString() };
  await sql`insert into integrations (provider, secret, meta, status, last_error) values ('meta', ${encrypt(page.access_token)}, ${sql.json(meta as never)}, 'connected', null)
    on conflict (provider) do update set secret = excluded.secret, meta = excluded.meta, status = 'connected', last_error = null, updated_at = now()`;
  return { ...meta, pagesFound: pages.data.length, hasInstagram: !!page.instagram_business_account };
}
export const disconnect = () => sql`update integrations set status = 'disconnected', secret = null where provider = 'meta'`;

export async function me() {
  const c = await need();
  return jfetch<{ id: string; name?: string }>(`${G}/me?access_token=${c.token}`);
}

/** Sends a file from this computer to Meta's upload server. */
async function sendFile(url: string, path: string, token: string) {
  if (new URL(url).hostname !== 'rupload.facebook.com') throw new Error('Meta gave an unexpected upload address');
  const file = await openAsBlob(path);
  const r = await jfetch<{ success?: boolean }>(url, { method: 'POST', headers: { authorization: `OAuth ${token}`, offset: '0', file_size: String(file.size), 'content-type': 'application/octet-stream' }, body: file, timeoutMs: 30 * 60_000 });
  if (!r.success) throw new Error('Meta did not take the video');
}
async function ready(id: string, token: string, tries: number) {
  for (let i = 0; i < tries; i++) {
    const s = await jfetch<{ status_code: string }>(`${G}/${id}?fields=status_code&access_token=${token}`);
    if (s.status_code === 'FINISHED') return;
    if (s.status_code === 'ERROR') throw new Error('Instagram could not process the video');
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error('Instagram is still processing the video. Try Publish again in a few minutes');
}
/** A Reel from a file on this computer. */
export async function reelFromFile(path: string, caption: string) {
  const c = await need();
  if (!c.igUserId) throw new Error('No Instagram Business account linked to your Facebook Page.');
  const box = await jfetch<{ id: string; uri: string }>(`${G}/${c.igUserId}/media`, { method: 'POST', body: new URLSearchParams({ media_type: 'REELS', upload_type: 'resumable', caption, access_token: c.token }) });
  await sendFile(box.uri, path, c.token);
  await ready(box.id, c.token, 100);
  return jfetch<{ id: string }>(`${G}/${c.igUserId}/media_publish`, { method: 'POST', body: new URLSearchParams({ creation_id: box.id, access_token: c.token }) });
}
export async function pageReelFromFile(path: string, description: string) {
  const c = await need();
  if (!c.pageId) throw new Error('No Facebook Page id');
  const s = await jfetch<{ video_id: string; upload_url: string }>(`${G}/${c.pageId}/video_reels`, { method: 'POST', body: new URLSearchParams({ upload_phase: 'start', access_token: c.token }) });
  await sendFile(s.upload_url, path, c.token);
  await jfetch(`${G}/${c.pageId}/video_reels`, { method: 'POST', body: new URLSearchParams({ upload_phase: 'finish', video_id: s.video_id, video_state: 'PUBLISHED', description, access_token: c.token }) });
  return { id: s.video_id };
}

type IgMedia = { id: string; caption?: string; media_type: string; media_product_type?: string; permalink?: string; timestamp: string; like_count?: number; comments_count?: number; insights?: { data: { name: string; values: { value: number }[] }[] } };
/** Your latest Instagram posts. Views and reach need the insights permission, so without it only likes and comments come back. */
export async function instagramPosts() {
  const c = await creds();
  if (!c?.igUserId) return [];
  const list = (extra: string) => jfetch<{ data: IgMedia[] }>(`${G}/${c.igUserId}/media?limit=50&fields=id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count${extra}&access_token=${c.token}`);
  const j = await list(',insights.metric(views,reach,saved,shares)').catch(() => list(''));
  return j.data.map((m) => ({ ...m, metric: (n: string) => m.insights?.data.find((d) => d.name === n)?.values[0]?.value ?? null }));
}
export async function facebookPosts() {
  const c = await creds();
  if (!c?.pageId) return [];
  return (await jfetch<{ data: { id: string; message?: string; created_time: string; permalink_url?: string; shares?: { count: number }; likes?: { summary: { total_count: number } }; comments?: { summary: { total_count: number } } }[] }>(
    `${G}/${c.pageId}/published_posts?limit=50&fields=id,message,created_time,permalink_url,shares,likes.summary(true).limit(0),comments.summary(true).limit(0)&access_token=${c.token}`)).data;
}

/** Instagram Business/Creator publishing via Graph API (image / reel / story from a PUBLIC url). */
export async function publishInstagram(opts: { caption: string; mediaUrl: string; kind: 'image' | 'reel' | 'story' }) {
  const c = await need();
  if (!c.igUserId) throw new Error('No Instagram Business account linked to your Facebook Page.');
  const params = new URLSearchParams({ access_token: c.token, caption: opts.caption });
  if (opts.kind === 'reel') { params.set('media_type', 'REELS'); params.set('video_url', opts.mediaUrl); }
  else if (opts.kind === 'story') { params.set('media_type', 'STORIES'); params.set('image_url', opts.mediaUrl); }
  else params.set('image_url', opts.mediaUrl);
  const cr = await jfetch<{ id: string }>(`${G}/${c.igUserId}/media`, { method: 'POST', body: params });
  if (opts.kind !== 'image') {
    await ready(cr.id, c.token, 40);
  }
  const p = await jfetch<{ id: string }>(`${G}/${c.igUserId}/media_publish`, { method: 'POST', body: new URLSearchParams({ creation_id: cr.id, access_token: c.token }) });
  return { id: p.id };
}

export async function publishFacebook(opts: { message: string; imageUrl?: string }) {
  const c = await need();
  if (!c.pageId) throw new Error('No Facebook Page id');
  const params = new URLSearchParams({ access_token: c.token });
  if (opts.imageUrl) { params.set('url', opts.imageUrl); params.set('caption', opts.message); } else params.set('message', opts.message);
  const j = await jfetch<{ id: string }>(`${G}/${c.pageId}/${opts.imageUrl ? 'photos' : 'feed'}`, { method: 'POST', body: params });
  return { id: j.id };
}

export async function instagramStats() {
  const c = await creds();
  if (!c?.igUserId) return null;
  const j = await jfetch<{ followers_count?: number; media_count?: number }>(`${G}/${c.igUserId}?fields=followers_count,media_count&access_token=${c.token}`);
  let reach: number | null = null;
  try {
    const ins = await jfetch<{ data: { values: { value: number }[] }[] }>(`${G}/${c.igUserId}/insights?metric=reach&period=day&access_token=${c.token}`);
    reach = ins.data?.[0]?.values?.at(-1)?.value ?? null;
  } catch { /* insights need extra permissions */ }
  return { followers: j.followers_count ?? null, posts: j.media_count ?? null, reach };
}

export async function facebookStats() {
  const c = await creds();
  if (!c?.pageId) return null;
  const j = await jfetch<{ followers_count?: number; fan_count?: number }>(`${G}/${c.pageId}?fields=followers_count,fan_count&access_token=${c.token}`);
  return { followers: j.followers_count ?? j.fan_count ?? null, posts: null, reach: null };
}
