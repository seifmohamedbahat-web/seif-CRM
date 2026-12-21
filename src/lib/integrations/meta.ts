import { env } from '../env';
import { sql } from '../db';
import { decrypt, encrypt } from '../crypto';
import { jfetch } from './http';

const G = process.env.META_GRAPH_BASE || 'https://graph.facebook.com/v21.0';

export type MetaCreds = { token: string; igUserId: string; pageId: string; pageName?: string; igUsername?: string; source: 'env' | 'wizard' };

/** Env vars win (power users); otherwise the token saved by the in-app Connect wizard (encrypted in the DB). */
export async function creds(): Promise<MetaCreds | null> {
  if (env('META_ACCESS_TOKEN')) return { token: env('META_ACCESS_TOKEN'), igUserId: env('META_IG_USER_ID'), pageId: env('META_PAGE_ID'), source: 'env' };
  const [r] = await sql`select secret, meta from integrations where provider = 'meta' and status = 'connected'`;
  if (!r?.secret) return null;
  const m = r.meta as { pageId: string; igUserId: string; pageName?: string; igUsername?: string };
  return { token: decrypt(r.secret), igUserId: m.igUserId ?? '', pageId: m.pageId ?? '', pageName: m.pageName, igUsername: m.igUsername, source: 'wizard' };
}
export const metaConfigured = async () => !!(await creds());
const need = async () => { const c = await creds(); if (!c) throw new Error('Meta is not connected (Settings → Connections).'); return c; };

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
    for (let i = 0; i < 20; i++) {
      const s = await jfetch<{ status_code: string }>(`${G}/${cr.id}?fields=status_code&access_token=${c.token}`);
      if (s.status_code === 'FINISHED') break;
      if (s.status_code === 'ERROR') throw new Error('Instagram could not process the video');
      await new Promise((r) => setTimeout(r, 3000));
    }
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
