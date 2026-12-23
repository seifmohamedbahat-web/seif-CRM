import { look as sql } from '@/lib/db';
import { openPage } from '@/lib/auth';
import { can } from '@/lib/rbac';
import Link from 'next/link';
import { Card, CardHead, Delta, PageHeader, Stat, Stats } from '@/components/ui';
import { rangeOf } from '@/lib/range';
import { contentStats } from '@/lib/stats';
import { NewPost, PostCard, type PostRow } from '@/components/content-board';

const COLS = ['written', 'designed', 'approved', 'published'] as const;
import { creds } from '@/lib/integrations/meta';
import { linked } from '@/lib/integrations/metricool';
import { tiktokStatus } from '@/lib/integrations/tiktok';
import { googleStatus } from '@/lib/integrations/google';
import { linkedinStatus } from '@/lib/integrations/linkedin';
import { isLocal } from '@/lib/local';
import { PostsWall, type Shown } from '@/components/posts-wall';
import { AccountsPanel, VideoPanel, type VideoRow } from '@/components/video-panel';

export const metadata = { title: 'Content' };
export const dynamic = 'force-dynamic';

export default async function Content({ searchParams }: { searchParams: Promise<{ net?: string }> }) {
  const u = await openPage('/content'), { net } = await searchParams;
  const rows = (await sql`select id, type, idea, captions, script, media_urls, platforms, status, scheduled_at, publish_result, note, video_id, (select name from videos v where v.id = posts.video_id) video from posts where status <> 'rejected' order by created_at desc limit 120`) as unknown as PostRow[];
  const by = Object.groupBy(rows, (r) => r.status);
  const wall = (await sql`select platform, external_id, title, url, kind, posted_at, views::int views, likes::int likes, comments::int comments, picture is not null pic, picture_url from social_posts order by posted_at desc nulls last limit 120`) as unknown as Shown[];
  const [m, tt, g, li, mc] = await Promise.all([creds(), tiktokStatus(), googleStatus(), linkedinStatus(), linked()]);
  const owner = can(u.role, 'personal');
  const videos = owner && isLocal() ? (await sql`select id, name, path, status, error, analysis, updated_at from videos where analysis is not null or status <> 'done' order by updated_at desc limit 8`) as unknown as VideoRow[] : null;
  const canPublish = can(u.role, 'content', 'full');
  const month = rangeOf({ range: '30' }), [n, was] = await Promise.all([contentStats(month), contentStats({ ...month, ...month.prev! })]);
  return (
    <>
      <PageHeader title="Content" sub="Idea → written → designed → approved → published. Captions come from the Copywriter agent; nothing posts without approval."
        actions={<span className="font-mono text-xs text-white/60">Instagram and Facebook: {m ? 'your own Meta app' : mc.instagram || mc.facebook ? 'Metricool' : 'off'}</span>} />
      <Stats className="mb-4">
        <Stat label="Posts in 30 days" value={n.posts} delta={<Delta now={n.posts} before={was.posts} than="the 30 days before" />} hint={`${n.waiting} waiting, ${n.approved} approved`} />
        <Stat label="Views" value={n.views.toLocaleString('en-US')} delta={<Delta now={n.views} before={was.views} than="the 30 days before" />} hint="Last 30 days" />
        <Stat label="Engagement" value={`${n.engagement}%`} hint="Likes, comments, shares and saves of the views" />
        <Stat label="New followers" value={n.followers.reduce((x, f) => x + f.grew, 0).toLocaleString('en-US')} hint={can(u.role, 'analytics') ? <Link href="/analytics?tab=content" className="hover:text-white">See every network in Analytics</Link> : 'Last 30 days'} />
      </Stats>
      <PostsWall posts={wall} platform={net} canRead={can(u.role, 'content', 'full')} />
      {canPublish && (
        <div className="mb-4 grid items-start gap-4">
          {videos && <Card><CardHead title="Your videos" sub="The Content agent finds them on this computer. Analyzing sends the video to Gemini, which watches it and listens to it." /><VideoPanel rows={videos} /></Card>}
          <Card><CardHead title="Your accounts" sub="Reads your latest posts and works out what does well" /><AccountsPanel connected={[{ name: 'Instagram', on: !!m?.igUserId || !!mc.instagram, via: !m?.igUserId && 'Metricool' }, { name: 'Facebook', on: !!m?.pageId || !!mc.facebook, via: !m?.pageId && 'Metricool' }, { name: 'TikTok', on: tt.connected || !!mc.tiktok, via: !tt.connected && 'Metricool' }, { name: 'YouTube', on: g.connected }, { name: 'LinkedIn (posting only)', on: li.connected }]} /></Card>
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
