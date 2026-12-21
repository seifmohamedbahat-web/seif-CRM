import { sql } from '../db';
import { askJson } from '../llm';
import { getSettings } from '../settings';
import { logActivity, type Actor } from '../activity';
import * as meta from '../integrations/meta';
import { linkedinStatus, publishLinkedIn } from '../integrations/linkedin';
import * as postiz from '../integrations/postiz';
import { errMsg } from '../util';

export const PLATFORMS = ['instagram', 'facebook', 'tiktok', 'linkedin', 'x', 'youtube'] as const;
export type Platform = (typeof PLATFORMS)[number];

export async function generateCaptions(idea: string, type: string, platforms: string[], lang: 'ar-eg' | 'en' = 'ar-eg') {
  const s = await getSettings();
  const ai = await askJson<{ captions: Record<string, string>; script?: string }>(
    `You are the social copywriter for ${s.brand.name} (${s.brand.services}). Brand voice: confident, clear, builder-minded, no hype. Language: ${lang === 'ar-eg' ? 'Egyptian Arabic' : 'English'} (keep tech terms in English).
Return {"captions": { "<platform>": string }, "script": string}. One caption per requested platform, tuned to it (Instagram: hook line + short body + 5-8 hashtags; LinkedIn: professional, no hashtag spam; X: <270 chars; TikTok/YouTube: short + hook). If type is reel, "script" = a 20-30s reel script with beats; otherwise "".`,
    JSON.stringify({ idea, type, platforms }), 'smart');
  if (ai?.captions) return { captions: ai.captions, script: ai.script ?? '' };
  const base = `${idea}\n\n— ${s.brand.name}`;
  return {
    captions: Object.fromEntries(platforms.map((p) => [p, p === 'x' ? base.slice(0, 270) : `${base}\n\n#webdevelopment #shopify #egypt`])),
    script: type === 'reel' ? `Hook (0-3s): ${idea}\nProof (3-15s): show the work on screen\nCTA (15-25s): DM "site" for a free demo` : '',
  };
}

/** Publishes an approved post to each platform. Direct Meta Graph for IG/FB; Postiz (if configured) for the rest; otherwise marks manual. */
export async function publishPost(id: string, actor: Actor) {
  const [p] = await sql`select * from posts where id = ${id}`;
  if (!p) throw new Error('Post not found');
  if (p.status !== 'approved') throw new Error('Only approved posts can be published');
  const media: string[] = p.media_urls ?? [];
  const result: Record<string, string> = {};
  for (const pl of p.platforms as string[]) {
    const caption = (p.captions as Record<string, string>)[pl] ?? p.idea;
    try {
      if (pl === 'instagram' && (await meta.metaConfigured()) && media[0]) {
        const kind = p.type === 'reel' ? 'reel' : p.type === 'story' ? 'story' : 'image';
        const r = await meta.publishInstagram({ caption, mediaUrl: media[0], kind });
        result[pl] = `published:${r.id}`;
      } else if (pl === 'facebook' && (await meta.metaConfigured())) {
        const r = await meta.publishFacebook({ message: caption, imageUrl: media[0] });
        result[pl] = `published:${r.id}`;
      } else if (pl === 'linkedin' && !media.length && (await linkedinStatus()).connected) {
        const r = await publishLinkedIn(caption);
        result[pl] = `published:${r.id}`;
      } else if (postiz.postizConfigured()) {
        const ints = await postiz.integrations();
        const i = ints.find((x) => x.identifier.startsWith(pl === 'x' ? 'x' : pl));
        if (!i) { result[pl] = 'manual: no Postiz channel connected for this platform'; continue; }
        await postiz.schedule(i.id, i.identifier, caption, media, p.scheduled_at ? new Date(p.scheduled_at) : new Date(Date.now() + 120000));
        result[pl] = 'scheduled via Postiz';
      } else result[pl] = 'manual: copy the caption and post it yourself';
    } catch (e) { result[pl] = `failed: ${errMsg(e)}`; }
  }
  const allDone = Object.values(result).every((v) => !v.startsWith('failed'));
  const needsManual = Object.values(result).some((v) => v.startsWith('manual'));
  await sql`update posts set publish_result = ${sql.json(result as never)}, status = ${allDone && !needsManual ? 'published' : 'approved'}, published_at = ${allDone && !needsManual ? new Date() : null} where id = ${id}`;
  await logActivity(actor, 'publish attempt', 'post', id, result);
  return result;
}
