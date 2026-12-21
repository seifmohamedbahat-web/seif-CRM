import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { Card, CardHead, PageHeader } from '@/components/ui';
import { NewPost, PostCard, type PostRow } from '@/components/content-board';

const COLS = ['written', 'designed', 'approved', 'published'] as const;
import { has } from '@/lib/env';
import { creds } from '@/lib/integrations/meta';
import { tiktokStatus } from '@/lib/integrations/tiktok';
import { googleStatus } from '@/lib/integrations/google';
import { linkedinStatus } from '@/lib/integrations/linkedin';
import { isLocal } from '@/lib/local';
import { AccountsPanel, VideoPanel, type VideoRow } from '@/components/video-panel';

export const metadata = { title: 'Content' };
export const dynamic = 'force-dynamic';

export default async function Content() {
  const u = await pageAccess('content', 'view');
  const rows = (await sql`select id, type, idea, captions, script, media_urls, platforms, status, scheduled_at, publish_result, note, video_id, (select name from videos v where v.id = posts.video_id) video from posts where status <> 'rejected' order by created_at desc limit 120`) as unknown as PostRow[];
  const by = Object.groupBy(rows, (r) => r.status);
  const [m, tt, g, li] = await Promise.all([creds(), tiktokStatus(), googleStatus(), linkedinStatus()]);
  const owner = can(u.role, 'team', 'full');
  const videos = owner && isLocal() ? (await sql`select id, name, path, status, error, analysis, updated_at from videos where analysis is not null or status <> 'done' order by updated_at desc limit 8`) as unknown as VideoRow[] : null;
  const canPublish = can(u.role, 'content', 'full');
  return (
    <>
      <PageHeader title="Content" sub="Idea → written → designed → approved → published. Captions come from the Copywriter agent; nothing posts without approval."
        actions={<span className="font-mono text-xs text-white/60">Meta direct: {m ? 'on' : 'off'} · Postiz: {has('POSTIZ_API_KEY') ? 'on' : 'off'}</span>} />
      {canPublish && (
        <div className="mb-4 grid items-start gap-4">
          {videos && <Card><CardHead title="Your videos" sub="The Content agent finds them on this computer. Analyzing sends the video to Gemini, or pictures from it to Claude, whichever you connected." /><VideoPanel rows={videos} /></Card>}
          <Card><CardHead title="Your accounts" sub="Reads your latest posts and works out what does well" /><AccountsPanel connected={[{ name: 'Instagram', on: !!m?.igUserId }, { name: 'Facebook', on: !!m?.pageId }, { name: 'TikTok', on: tt.connected }, { name: 'YouTube', on: g.connected }, { name: 'LinkedIn (posting only)', on: li.connected }]} /></Card>
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-[320px_1fr]">
        <Card className="h-fit"><CardHead title="New post" /><NewPost /></Card>
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
          {COLS.map((c) => (
            <section key={c}>
              <div className="mb-2 flex items-center justify-between px-1 text-xs text-white/55"><span>{c}</span><span className="font-mono text-white/60">{(by[c] ?? []).length}</span></div>
              <div className="min-h-[120px] space-y-2 rounded-xl border border-white/[0.06] bg-white/[0.015] p-2">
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
