import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { Card, CardHead, PageHeader } from '@/components/ui';
import { NewPost, PostCard, type PostRow } from '@/components/content-board';

const COLS = ['written', 'designed', 'approved', 'published'] as const;
import { has } from '@/lib/env';
import { metaConfigured } from '@/lib/integrations/meta';

export const metadata = { title: 'Content' };
export const dynamic = 'force-dynamic';

export default async function Content() {
  const u = await pageAccess('content', 'view');
  const rows = (await sql`select id, type, idea, captions, script, media_urls, platforms, status, scheduled_at, publish_result, note from posts where status <> 'rejected' order by created_at desc limit 120`) as unknown as PostRow[];
  const by = Object.groupBy(rows, (r) => r.status);
  const metaOn = await metaConfigured();
  const canPublish = can(u.role, 'content', 'full');
  return (
    <>
      <PageHeader eyebrow="Work" title="Content" accent="calendar." sub="Idea → written → designed → approved → published. Captions come from the Copywriter agent; nothing posts without approval."
        actions={<span className="font-mono text-[11px] text-white/40">Meta direct: {metaOn ? 'on' : 'off'} · Postiz: {has('POSTIZ_API_KEY') ? 'on' : 'off'}</span>} />
      <div className="grid gap-4 xl:grid-cols-[320px_1fr]">
        <Card className="h-fit"><CardHead num="01" title="New post" /><NewPost /></Card>
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
          {COLS.map((c) => (
            <section key={c}>
              <div className="mb-2 flex items-center justify-between px-1 text-[10px] font-bold uppercase tracking-[0.18em] text-white/55"><span>{c}</span><span className="font-mono text-white/30">{(by[c] ?? []).length}</span></div>
              <div className="min-h-[120px] space-y-2 rounded-2xl border border-white/[0.06] bg-white/[0.015] p-2">
                {(by[c] ?? []).map((p) => <PostCard key={p.id} p={p} canPublish={canPublish} />)}
                {!(by[c] ?? []).length && <div className="py-8 text-center text-[11px] text-white/20">empty</div>}
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
