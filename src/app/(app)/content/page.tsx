import { look as sql } from '@/lib/db';
import { openPage } from '@/lib/auth';
import { can } from '@/lib/rbac';
import Link from 'next/link';
import { Suspense } from 'react';
import { Delta, PageHeader, Stat, Stats } from '@/components/ui';
import { rangeOf, type RangeQuery } from '@/lib/range';
import { RangePicker } from '@/components/range-picker';
import { within } from '@/lib/period';
import { levelOf, VALUE } from '@/lib/post-analysis';
import { contentStats } from '@/lib/stats';
import { isLocal } from '@/lib/local';
import { PostsWall, type Shown } from '@/components/posts-wall';
import { ContentMeta, ContentMetaWait } from '@/components/content-meta';

export const metadata = { title: 'Content' };
export const dynamic = 'force-dynamic';

/** Only the numbers of what you posted. Press a post to see why it did well or badly, and what Seifo saw in the video. */
export default async function Content({ searchParams }: { searchParams: Promise<{ net?: string } & RangeQuery> }) {
  const u = await openPage('/content'), q = await searchParams, range = rangeOf(q, 30);
  /** Both networks together, or one of them: the whole page follows the tab. */
  const net = q.net === 'instagram' || q.net === 'facebook' ? q.net : undefined, name = net === 'instagram' ? 'Instagram' : net === 'facebook' ? 'Facebook' : '';
  const href = (k?: string) => { const p = new URLSearchParams(); if (k) p.set('net', k); for (const x of ['range', 'from', 'to'] as const) if (typeof q[x] === 'string') p.set(x, q[x] as string); const t = p.toString(); return t ? `/content?${t}` : '/content'; };
  /** The wall shows every post unless you picked dates: the numbers above follow the last 30 days, but a reel from two months ago is still yours. */
  const wallRange = q.range || q.from || q.to ? range : rangeOf({}, 'all');
  const wall = ((await sql`with typical as (select platform, percentile_cont(0.5) within group (order by v) m from (select platform, ${VALUE()} v from social_posts) x group by platform)
    select p.platform, p.external_id, p.title, p.url, p.kind, p.posted_at, p.views::int views, p.likes::int likes, p.comments::int comments, p.picture is not null pic,
      case when t.m > 0 then (${VALUE()})::float / t.m else 1 end ratio
    from social_posts p join typical t on t.platform = p.platform where ${within('p.posted_at', wallRange)} order by p.posted_at desc nulls last limit 200`) as unknown as (Omit<Shown, 'level'>)[]).map((p) => ({ ...p, ratio: Number(p.ratio), level: levelOf(Number(p.ratio)) })) as Shown[];
  const [n, was] = await Promise.all([contentStats(range, net), range.prev ? contentStats({ ...range, ...range.prev }, net) : Promise.resolve(null)]);
  return (
    <>
      <PageHeader title="Content" sub="The numbers of your posts and reels. Press one to see what is good and bad in it." />
      <nav aria-label="Network" className="mb-4 flex gap-6 border-b border-line text-sm">{([[undefined, 'Both together'], ['instagram', 'Instagram'], ['facebook', 'Facebook']] as const).map(([k, label]) => <Link key={label} href={href(k)} className={`-mb-px border-b-2 pb-2 ${net === k ? 'border-brand-500 text-white' : 'border-transparent text-white/60 hover:text-white'}`}>{label}</Link>)}</nav>
      <div className="mb-4"><RangePicker range={range} /></div>
      <Stats className="mb-4">
        <Stat label={`${name ? `${name} posts` : 'Posts'}, ${range.label.toLowerCase()}`} value={n.posts} delta={was && <Delta now={n.posts} before={was.posts} than="the days before" />} hint="On your connected accounts" />
        <Stat label={name ? `${name} views` : 'Views'} value={n.views.toLocaleString('en-US')} delta={was && <Delta now={n.views} before={was.views} than="the days before" />} hint={range.label} />
        <Stat label="Engagement" value={`${n.engagement}%`} hint="Likes, comments, shares and saves of the views" />
        <Stat label="New followers" value={n.followers.reduce((x, f) => x + f.grew, 0).toLocaleString('en-US')} hint={can(u.role, 'analytics') ? <Link href="/analytics?tab=content" className="hover:text-white">See every network in Analytics</Link> : range.label} />
      </Stats>
      <Suspense fallback={<ContentMetaWait />}><div className="mb-6"><ContentMeta range={range} net={net} /></div></Suspense>
      <PostsWall posts={wall} platform={net} hideNav canRead={can(u.role, 'content', 'full')} canWatch={isLocal() && can(u.role, 'personal')} />
    </>
  );
}
