// The content part of the daily, weekly and monthly report: how the newest video did, what was best and worst in the days, and what to change.
import { look as sql } from './db';
import { analyzePost, LEVEL, levelOf, VALUE } from './post-analysis';
import { startWatch, watchState, type Watched } from './agents/watch-post';
import { within } from './period';
import { isLocal } from './local';
import type { Range } from './range';

type Row = { platform: string; external_id: string; title: string | null; kind: string | null; posted_at: Date | null; views: number | null; ratio: number };
export type ContentPart = {
  posts: number; views: number;
  latest: null | { platform: string; title: string; posted: string; views: number | null; ratio: number; level: string; why: string[]; next: string[]; watched: Watched | null };
  best: null | { platform: string; title: string; ratio: number }; weakest: null | { platform: string; title: string; ratio: number };
  improve: string[];
};
const NET: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube', linkedin: 'LinkedIn', x: 'X' };
const cut = (s: string | null, n = 70) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, n) || 'بدون عنوان';

/** The video is watched on this computer. When the report is written here and the newest video was not watched yet, it is watched now, for up to `waitMs`. */
async function watched(platform: string, id: string, waitMs: number): Promise<Watched | null> {
  const now = await watchState(platform, id).catch(() => null);
  if (now?.status === 'done' || !isLocal() || !waitMs) return now?.status === 'done' ? now : null;
  try { await startWatch(platform, id); } catch { return null; }
  for (let t = 0; t < waitMs; t += 5000) { await new Promise((ok) => setTimeout(ok, 5000)); const s = await watchState(platform, id); if (s?.status === 'done') return s; if (s?.status === 'failed') return null; }
  return null;
}

export async function contentPart(r: Range, o: { waitMs?: number } = {}): Promise<ContentPart> {
  const typical = sql`with typical as (select platform, percentile_cont(0.5) within group (order by v) m from (select platform, ${VALUE()} v from social_posts) x group by platform)`;
  const rows = (await sql`${typical} select p.platform, p.external_id, p.title, p.kind, p.posted_at, p.views::float views, case when t.m > 0 then (${VALUE()})::float / t.m else 1 end ratio
    from social_posts p join typical t on t.platform = p.platform where ${within('p.posted_at', r)} order by p.posted_at desc`) as unknown as Row[];
  const [newest] = (await sql`${typical} select p.platform, p.external_id, p.title, p.kind, p.posted_at, p.views::float views, case when t.m > 0 then (${VALUE()})::float / t.m else 1 end ratio
    from social_posts p join typical t on t.platform = p.platform order by p.posted_at desc nulls last limit 1`) as unknown as Row[];
  const byRatio = [...rows].sort((a, b) => Number(b.ratio) - Number(a.ratio)), best = byRatio[0], weak = byRatio.at(-1);
  let latest: ContentPart['latest'] = null;
  if (newest) {
    const [a, w] = await Promise.all([analyzePost(newest.platform, newest.external_id).catch(() => null), watched(newest.platform, newest.external_id, o.waitMs ?? 0)]);
    latest = { platform: newest.platform, title: cut(newest.title), posted: new Date(newest.posted_at ?? Date.now()).toISOString().slice(0, 10), views: newest.views === null ? null : Number(newest.views), ratio: Number(newest.ratio), level: LEVEL[levelOf(Number(newest.ratio))], why: a?.why ?? [], next: a?.next ?? [], watched: w };
  }
  const weakest = weak && Number(weak.ratio) < 0.9 && weak !== best ? weak : null;
  const weakAnalysis = weakest ? await analyzePost(weakest.platform, weakest.external_id).catch(() => null) : null;
  const improve = [...new Set([...(latest?.watched?.improve ?? []), ...(latest?.next ?? []), ...(weakAnalysis?.next ?? [])].map((x) => x.trim()).filter(Boolean))].slice(0, 6);
  return {
    posts: rows.length, views: rows.reduce((n, p) => n + (Number(p.views) || 0), 0), latest, improve,
    best: best && Number(best.ratio) >= 1 ? { platform: best.platform, title: cut(best.title), ratio: Number(best.ratio) } : null,
    weakest: weakest ? { platform: weakest.platform, title: cut(weakest.title), ratio: Number(weakest.ratio) } : null,
  };
}

const pct = (r: number) => (r >= 1 ? `${r.toFixed(1)}x` : `${Math.round(r * 100)}%`);
/** The same part in plain Egyptian Arabic, for the report itself. It does not depend on the AI being there. */
export function contentText(c: ContentPart, period: string): string {
  if (!c.latest && !c.posts) return `\n\nالكونتنت: مفيش بوستات اتقرت من حساباتك ${period}. اضغط Read my accounts في صفحة Content.`;
  const out: string[] = [`الكونتنت ${period}: ${c.posts} بوست وريل، ${Math.round(c.views).toLocaleString('en-US')} مشاهدة.`];
  if (c.best) out.push(`الأحسن: «${c.best.title}» على ${NET[c.best.platform] ?? c.best.platform} (${pct(c.best.ratio)} من المعتاد).`);
  if (c.weakest) out.push(`الأضعف: «${c.weakest.title}» على ${NET[c.weakest.platform] ?? c.weakest.platform} (${pct(c.weakest.ratio)} من المعتاد).`);
  const l = c.latest;
  if (l) {
    out.push(`آخر فيديو نزلته: «${l.title}» على ${NET[l.platform] ?? l.platform} يوم ${l.posted}${l.views !== null ? `، ${Math.round(l.views).toLocaleString('en-US')} مشاهدة` : ''}، ${pct(l.ratio)} من المعتاد على الحساب ده، يعني ${l.level.toLowerCase()}.`);
    if (l.watched?.summary) out.push(`اللي شفته في الفيديو: ${l.watched.summary}${l.watched.hook ? ` الهوك: ${l.watched.hook.what} (${l.watched.hook.score}/10).` : ''}`);
    if (l.watched?.good?.length) out.push(`الحلو: ${l.watched.good.slice(0, 2).join('، ')}.`);
    if (l.watched?.bad?.length) out.push(`الوحش: ${l.watched.bad.slice(0, 2).join('، ')}.`);
    if (!l.watched) out.push('الفيديو لسه ما اتحللش بالصورة والصوت: افتح الـ CRM على اللابتوب واضغط عليه في Content.');
  }
  if (c.improve.length) out.push(`محتاج يتحسن:\n${c.improve.map((x) => `- ${x}`).join('\n')}`);
  return `\n\n${out.join('\n')}`;
}
/** One short sentence for the call. */
export function contentSpoken(c: ContentPart): string {
  const l = c.latest;
  if (!l) return '';
  return `آخر فيديو «${l.title}» عمل ${pct(l.ratio)} من المعتاد${c.improve[0] ? `، والأهم تحسّنه: ${c.improve[0]}` : ''}.`;
}
