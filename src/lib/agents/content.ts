import { sql } from '../db';
import { askJson } from '../llm';
import { getSettings } from '../settings';
import { logActivity, type Actor } from '../activity';
import * as meta from '../integrations/meta';
import { linkedinStatus, publishLinkedIn } from '../integrations/linkedin';
import * as postiz from '../integrations/postiz';
import * as metricool from '../integrations/metricool';
import * as windsor from '../integrations/windsor';
import { errMsg } from '../util';
import { extname } from 'node:path';
import { ownPath } from '../computer';
import { MIME } from '../media';
import { isLocal } from '../local';
import { signedIn } from '../env';
import { sendToInbox, tiktokStatus } from '../integrations/tiktok';
import { uploadVideo } from '../integrations/youtube';
import { googleStatus } from '../integrations/google';

export const PLATFORMS = ['instagram', 'facebook', 'tiktok', 'linkedin', 'x', 'youtube'] as const;
export type Platform = (typeof PLATFORMS)[number];

export async function generateCaptions(idea: string, type: string, platforms: string[], lang: 'ar-eg' | 'en' = 'ar-eg') {
  const s = await getSettings();
  const ai = await askJson<{ captions: Record<string, string>; script?: string }>(
    `You are the social copywriter for ${s.brand.name} (${s.brand.services}). Brand voice: confident, clear, builder-minded, no hype. Language: ${lang === 'ar-eg' ? 'Egyptian Arabic' : 'English'} (keep tech terms in English).
Return {"captions": { "<platform>": string }, "script": string}. One caption per requested platform, tuned to it (Instagram: hook line + short body + 5-8 hashtags; LinkedIn: professional, no hashtag spam; X: <270 chars; TikTok/YouTube: short + hook). If type is reel, "script" = a 20-30s reel script with beats; otherwise "".
Use only what the idea says. Never invent results, numbers, client quotes, features or offers.`,
    JSON.stringify({ idea, type, platforms }), 'smart');
  if (ai?.captions) return { captions: ai.captions, script: ai.script ?? '' };
  const base = `${idea}\n\n${s.brand.name}`;
  return {
    captions: Object.fromEntries(platforms.map((p) => [p, p === 'x' ? base.slice(0, 270) : `${base}\n\n#webdevelopment #shopify #egypt`])),
    script: type === 'reel' ? `Hook (0-3s): ${idea}\nProof (3-15s): show the work on screen\nCTA (15-25s): DM "site" for a free demo` : '',
  };
}

/** One video from this computer to one account. */
async function publishFile(pl: Platform, f: { path: string; mime: string }, caption: string, title: string): Promise<string> {
  if ((pl === 'instagram' || pl === 'facebook') && (await meta.metaConfigured())) return `published:${(pl === 'instagram' ? await meta.reelFromFile(f.path, caption) : await meta.pageReelFromFile(f.path, caption)).id}`;
  if (pl === 'youtube' && (await googleStatus()).connected) {
    const r = await uploadVideo(f.path, f.mime, { title, description: caption });
    return `published:${r.url}${r.privacy === 'public' ? '' : ` (${r.privacy}, change it in YouTube Studio)`}`;
  }
  if (pl === 'tiktok' && (await tiktokStatus()).connected) { await sendToInbox(f.path, f.mime); return 'sent to your TikTok inbox: open TikTok, paste the caption and press Post'; }
  return 'manual: this account is not connected for video, so copy the caption and post it yourself';
}

/** Publishes an approved post to each platform: your own Meta or LinkedIn app when there is one, then Windsor.ai and Metricool (a sign-in is enough), then Postiz. Otherwise it is marked manual. */
export async function publishPost(id: string, actor: Actor) {
  const [p] = await sql`select * from posts where id = ${id}`;
  if (!p) throw new Error('Post not found');
  if (p.status !== 'approved') throw new Error('Only approved posts can be published');
  const media: string[] = p.media_urls ?? [];
  const result: Record<string, string> = {};
  const before = (p.publish_result ?? {}) as Record<string, string>;
  const kind = p.type === 'reel' ? 'reel' : p.type === 'story' ? 'story' : 'image';
  const at = p.scheduled_at && new Date(p.scheduled_at) > new Date() ? new Date(p.scheduled_at) : new Date(Date.now() + 120_000);
  const mc = signedIn().has('METRICOOL') && !p.video_id ? await metricool.brand().catch(() => null) : null;
  let file: { path: string; mime: string } | null = null;
  if (p.video_id) {
    if (!isLocal()) throw new Error('This video is on your computer. Publish it from Seifo CRM there.');
    const [v] = await sql`select path from videos where id = ${p.video_id}`;
    const path = ownPath(v.path);
    file = { path, mime: MIME[extname(path).toLowerCase()] ?? 'video/mp4' };
  }
  for (const pl of p.platforms as string[]) {
    const caption = (p.captions as Record<string, string>)[pl] ?? p.idea;
    if (/^(published|scheduled|sent)/.test(before[pl] ?? '')) { result[pl] = before[pl]; continue; } // pressing Publish again never posts twice
    try {
      if (file) { result[pl] = await publishFile(pl as Platform, file, caption, p.idea); continue; }
      if (pl === 'instagram' && (await meta.metaConfigured()) && media[0]) {
        const r = await meta.publishInstagram({ caption, mediaUrl: media[0], kind });
        result[pl] = `published:${r.id}`;
      } else if (pl === 'facebook' && (await meta.metaConfigured())) {
        const r = await meta.publishFacebook({ message: caption, imageUrl: media[0] });
        result[pl] = `published:${r.id}`;
      } else if (pl === 'linkedin' && !media.length && (await linkedinStatus()).connected) {
        const r = await publishLinkedIn(caption);
        result[pl] = `published:${r.id}`;
      } else if ((pl === 'instagram' || pl === 'facebook') && signedIn().has('WINDSOR_API_KEY') && (pl === 'facebook' || media[0])) {
        const r = await windsor.publish(pl, caption, media[0], kind);
        result[pl] = r ? `published:${r.id}` : 'manual: this account is not connected in Windsor.ai';
      } else if (mc?.networks.includes(pl) && (media[0] || !['instagram', 'youtube', 'tiktok'].includes(pl))) {
        await metricool.schedule(mc, pl, { caption, title: p.idea, media, type: p.type, at });
        result[pl] = 'scheduled via Metricool';
      } else if (postiz.postizConfigured()) {
        const ints = await postiz.integrations();
        const i = ints.find((x) => x.identifier.startsWith(pl === 'x' ? 'x' : pl));
        if (!i) { result[pl] = 'manual: no Postiz channel connected for this platform'; continue; }
        await postiz.schedule(i.id, i.identifier, caption, media, at);
        result[pl] = 'scheduled via Postiz';
      } else result[pl] = 'manual: copy the caption and post it yourself';
    } catch (e) { result[pl] = `failed: ${errMsg(e)}`; }
  }
  const allDone = Object.values(result).every((v) => !v.startsWith('failed'));
  const needsManual = Object.values(result).some((v) => /^(manual|sent)/.test(v));
  await sql`update posts set publish_result = ${sql.json(result as never)}, status = ${allDone && !needsManual ? 'published' : 'approved'}, published_at = ${allDone && !needsManual ? new Date() : null} where id = ${id}`;
  await logActivity(actor, 'publish attempt', 'post', id, result);
  return result;
}
