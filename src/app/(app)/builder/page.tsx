import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { getSettings } from '@/lib/settings';
import { pick } from '@/lib/llm';
import { claudeCodeReady, closeOrphans } from '@/lib/claude-code';
import { Builds, NewSite, type Build } from '@/components/ai-ui';
import { has } from '@/lib/env';
import { Card, CardHead, Empty, PageHeader, Tag } from '@/components/ui';
import { SeifoConsole } from '@/components/seifo-console';
import { ChangeRequestRow, type CR } from '@/components/misc-ui';

export const metadata = { title: 'Builder' };
export const dynamic = 'force-dynamic';

export default async function Builder() {
  const u = await pageAccess('demos', 'edit');
  const s = await getSettings();
  const owner = can(u.role, 'site', 'edit');
  const crs = (await sql`select id, scope, repo, pr_number, pr_url, title, status, preview_url, created_by, created_at from change_requests where ${owner} or scope = 'clients' order by created_at desc limit 20`) as unknown as CR[];
  const ai = pick('code');
  const provider = ai.provider;
  const full = can(u.role, 'demos', 'full');
  if (full) await closeOrphans();
  const builds = full ? (await sql`select id, kind, name, folder, model, status, log, result, created_at, session_id, company_id from builds order by created_at desc limit 20`) as unknown as Build[] : [];
  return (
    <>
      <PageHeader title="Builder" sub={owner ? 'Claude Code builds new sites on this computer. The chat below edits sites that are already on GitHub.' : 'Create demos and edit client projects. Your role cannot touch the main site.'} />
      {full && (
        <div className="mb-8 grid items-start gap-4 xl:grid-cols-[1fr_1.2fr]">
          <Card><CardHead title="New site with Claude Code" /><NewSite ready={claudeCodeReady()} /></Card>
          <Card><CardHead title="Built by Claude Code" /><Builds builds={builds} /></Card>
        </div>
      )}
      <h2 className="mb-1 text-lg font-semibold">Edit a live site</h2>
      <p className="mb-4 text-sm text-muted">Every change is a pull request with a Vercel preview. Nothing goes live until you press Publish.</p>
      <div className="mb-4 flex flex-wrap gap-x-5 gap-y-2">
        <Tag tone={provider === 'template' ? 'amber' : 'green'}>AI: {provider === 'template' ? 'no AI key, chat is limited' : ai.model}</Tag>
        {owner && <Tag tone={has('GITHUB_TOKEN_HQ') && s.site.repo ? 'green' : 'amber'}>My site: {s.site.repo || 'set repo in Brand & site'}</Tag>}
        <Tag tone={has('GITHUB_TOKEN_CLIENTS') && s.clients.org ? 'green' : 'amber'}>Clients org: {s.clients.org || 'not set'}</Tag>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card className="overflow-hidden"><SeifoConsole mode="page" name="Builder" provider={provider} builder /></Card>
        <Card className="h-fit">
          <CardHead title="Change requests" sub="Preview → Publish → (Revert)" />
          {crs.length === 0 ? <Empty title="No changes yet" sub={owner ? 'Try: “Change the hero headline on my portfolio to …”' : 'Try: “Create the client project for <lead>”'} /> : <ul className="divide-y divide-white/[0.06]">{crs.map((c) => <ChangeRequestRow key={c.id} c={c} canAct />)}</ul>}
        </Card>
      </div>
    </>
  );
}
