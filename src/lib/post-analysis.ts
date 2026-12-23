// What one post or reel did, compared with the others of the same account, and why. The numbers are computed here; the AI only explains them.
import { sql } from './db';
import { askJson } from './llm';

const TZ = 'Africa/Cairo';
/** Views when the platform gives them, otherwise likes and comments. Only compared inside one platform. */
export const VALUE = () => sql`coalesce(views, reach, coalesce(likes, 0) + 2 * coalesce(comments, 0) + 3 * coalesce(shares, 0))`;
export const median = (l: number[]) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return !s.length ? 0 : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export type Level = 'best' | 'good' | 'typical' | 'weak';
export const levelOf = (ratio: number): Level => (ratio >= 1.5 ? 'best' : ratio >= 1 ? 'good' : ratio >= 0.6 ? 'typical' : 'weak');
export const LEVEL: Record<Level, string> = { best: 'One of the best', good: 'Better than usual', typical: 'About typical', weak: 'Weaker than usual' };

export type Analysis = { level: Level; rank: number; of: number; ratio: number; facts: string[]; summary: string; why: string[]; next: string[]; ai: boolean };

export async function analyzePost(platform: string, id: string): Promise<Analysis> {
  const all = (await sql`select external_id, title, kind, duration_s, views::float views, likes::float likes, comments::float comments, shares::float shares, saves::float saves, ${VALUE()}::float value,
    trim(to_char(posted_at at time zone ${TZ}, 'Day')) as day, extract(hour from posted_at at time zone ${TZ})::int as hour from social_posts where platform = ${platform}`) as unknown as { external_id: string; title: string | null; kind: string | null; duration_s: number | null; views: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null; value: number; day: string | null; hour: number | null }[];
  const me = all.find((p) => p.external_id === id);
  if (!me) throw new Error('This post is not in the list any more. Press Read my accounts again');
  const typical = median(all.map((p) => p.value)), ratio = typical ? me.value / typical : 1, rank = all.filter((p) => p.value > me.value).length + 1, best = [...all].sort((a, b) => b.value - a.value)[0];
  const unit = me.views !== null ? 'views' : 'likes and comments', fmt = (n: number | null) => (n === null ? 'not given' : Math.round(n).toLocaleString('en-US'));
  const facts = [
    `${fmt(me.value)} ${unit}, number ${rank} of ${all.length} on this account`,
    `Typical post here: ${fmt(typical)} ${unit}, so this one is ${ratio >= 1 ? `${ratio.toFixed(1)}x` : `${Math.round(ratio * 100)}% of`} the typical${ratio >= 1 ? '' : ' post'}`,
    me.views !== null ? `Likes ${fmt(me.likes)}, comments ${fmt(me.comments)}, shares ${fmt(me.shares)}, saves ${fmt(me.saves)}; ${me.views ? `${(((me.likes ?? 0) + (me.comments ?? 0) + (me.shares ?? 0) + (me.saves ?? 0)) / me.views * 100).toFixed(1)}% of the viewers reacted` : 'nobody saw it yet'}` : `Likes ${fmt(me.likes)}, comments ${fmt(me.comments)}`,
    ...(me.duration_s ? [`Length ${Math.round(me.duration_s)} s`] : []),
    ...(me.day && me.hour !== null ? [`Posted on ${me.day} at ${String(me.hour).padStart(2, '0')}:00 Cairo time`] : []),
  ], level = levelOf(ratio);
  const ai = await askJson<{ summary?: string; why?: string[]; next?: string[] }>(
    `You explain how one social video or post did for a web developer who sells Shopify and custom websites. You are given exact numbers. Use only those and the caption, never invent numbers, audiences or causes you cannot see. Say plainly if there is too little data to know why. Write in the language of the caption (Egyptian Arabic if it is Arabic, otherwise English), short and direct. Return {"summary": one sentence saying whether it did well and by how much, "why": up to 3 short reasons that the numbers and the caption support, "next": up to 2 concrete things to change in the next one}.`,
    JSON.stringify({ platform, level: LEVEL[level], caption: me.title, kind: me.kind, facts, bestOnThisAccount: best.external_id === id ? 'this one' : { caption: best.title, value: best.value, length_s: best.duration_s } }), 'smart');
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((i): i is string => typeof i === 'string' && !!i.trim()).map((i) => i.trim()).slice(0, 3) : []);
  return {
    level, rank, of: all.length, ratio, facts, ai: !!ai?.summary,
    summary: ai?.summary?.trim() || `${LEVEL[level]}: number ${rank} of ${all.length} here.`,
    why: list(ai?.why), next: list(ai?.next),
  };
}
