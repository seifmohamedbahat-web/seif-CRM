import { look as sql } from '@/lib/db';
import { openPage } from '@/lib/auth';
import { can } from '@/lib/rbac';
import Link from 'next/link';
import { Card, CardHead, Delta, PageHeader, Stat, Stats } from '@/components/ui';
import { rangeOf, type RangeQuery } from '@/lib/range';
import { RangePicker } from '@/components/range-picker';
import { within } from '@/lib/period';
import { levelOf, VALUE } from '@/lib/post-analysis';
import { contentStats } from '@/lib/stats';
import { NewPost, PostCard, type PostRow } from '@/components/content-board';

const COLS = ['written', 'designed', 'approved', 'published'] as const;
import { creds } from '@/lib/integrations/meta';
import { linked } from '@/lib/integrations/metricool';
import { googleStatus } from '@/lib/integrations/google';
import { linkedinStatus } from '@/lib/integrations/linkedin';
import { isLocal } from '@/lib/local';
import { PostsWall, type Shown } from '@/components/posts-wall';
import { AccountsPanel, VideoPanel, type VideoRow } from '@/components/video-panel';

export const metadata = { title: 'Content' };
export const dynamic = 'force-dynamic';

export default async function Content({ searchParams }: { searchParams: Promise<{ net?: string } & RangeQuery> }) {
  const u = await openPage('/content'), q = await searchParams, { net } = q, range = rangeOf(q, 30);
  const rows = (await sql`select id, type, idea, captions, script, media_urls, platforms, status, scheduled_at, publish_result, note, video_id, (select name from videos v where v.id = posts.video_id) video from posts where status <> 'rejected' order by created_at desc limit 120`) as unknown as PostRow[];
  const by = Object.groupBy(rows, (r) => r.status);
  const wall = ((await sql`with typical as (select platform, percentile_cont(0.5) within group (order by v) m from (select platform, ${VALUE()} v from social_posts) x group by platform)
    select p.platform, p.external_id, p.title, p.url, p.kind, p.posted_at, p.views::int views, p.likes::int likes, p.comments::int comments, p.picture is not null pic,
      case when t.m > 0 then (${VALUE()})::float / t.m else 1 end ratio
    from social_posts p join typical t on t.platform = p.platform where ${within('p.posted_at', range)} order by p.posted_at desc nulls last limit 200`) as unknown as (Omit<Shown, 'level'>)[]).map((p) => ({ ...p, ratio: Number(p.ratio), level: levelOf(Number(p.ratio)) })) as Shown[];
  const [m, g, li, mc] = await Promise.all([creds(), googleStatus(), linkedinStatus(), linked()]);
  const owner = can(u.role, 'personal');
  const videos = owner && isLocal() ? (await sql`select id, name, path, status, error, analysis, updated_at from videos where analysis is not null or status <> 'done' order by updated_at desc limit 8`) as unknown as VideoRow[] : null;
  const canPublish = can(u.role, 'content', 'full');
  const [n, was] = await Promise.all([contentStats(range), range.prev ? contentStats({ ...range, ...range.prev }) : Promise.resolve(null)]);
  return (
    <>
      <PageHeader title="Content" sub="Idea → written → designed → approved → published. Captions come from the Copywriter agent; nothing posts without approval."
        actions={<span className="font-mono text-xs text-white/60">Instagram and Facebook: {m ? 'your own Meta app' : mc.instagram || mc.facebook ? 'Metricool' : 'off'}</span>} />
      <div className="mb-4"><RangePicker range={range} /></div>
      <Stats className="mb-4">
        <Stat label={`Posts, ${range.label.toLowerCase()}`} value={n.posts} delta={was && <Delta now={n.posts} before={was.posts} than="the days before" />} hint={`${n.waiting} waiting, ${n.approved} approved`} />
        <Stat label="Views" value={n.views.toLocaleString('en-US')} delta={was && <Delta now={n.views} before={was.views} than="the days before" />} hint={range.label} />
        <Stat label="Engagement" value={`${n.engagement}%`} hint="Likes, comments, shares and saves of the views" />
        <Stat label="New followers" value={n.followers.reduce((x, f) => x + f.grew, 0).toLocaleString('en-US')} hint={can(u.role, 'analytics') ? <Link href="/analytics?tab=content" className="hover:text-white">See every network in Analytics</Link> : 'Last 30 days'} />
      </Stats>
      <PostsWall posts={wall} platform={net} canRead={can(u.role, 'content', 'full')} />
      {canPublish && (
        <div className="mb-4 grid items-start gap-4">
          {videos && <Card><CardHead title="Your videos" sub="The Content agent finds them on this computer. Analyzing sends the video to Gemini, which watches it and listens to it." /><VideoPanel rows={videos} /></Card>}
          <Card><CardHead title="Your accounts" sub="Reads your latest posts and works out what does well" /><AccountsPanel connected={[{ name: 'Instagram', on: !!m?.igUserId || !!mc.instagram, via: !m?.igUserId && 'Metricool' }, { name: 'Facebook', on: !!m?.pageId || !!mc.facebook, via: !m?.pageId && 'Metricool' }, { name: 'YouTube', on: g.connected }, { name: 'LinkedIn (posting only)', on: li.connected }]} /></Card>
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-[320px_1fr]">
        <Card className="h-fit"><CardHead title="New post" /><NewPost /></Card>
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
          {COLS.map((c) => (
            <section key={c}>
              <div className="mb-2 flex items-center justify-between px-1 text-xs text-white/55"><span>{c}</span><span className="font-mono text-white/60">{(by[c] ?? []).length}</span></div>
              <div className="min-h-[120px] space-y-2 rounded-xl border border-line bg-tint p-2">
                {(by[c] ?? []).map((p) => <PostCard key={p.id} p={p} canPublish={canPublish} />)}
                {!(by[c] ?? []).length && <div className="py-8 text-center text-xs text-white/20">empty</div>}
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
