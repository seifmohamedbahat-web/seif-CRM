import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { claudeCodeReady, closeOrphans } from '@/lib/claude-code';
import { liveRepos } from '@/lib/agents/live-site';
import { Builds, EditSite, NewSite, TestClaudeCode, type Build } from '@/components/ai-ui';
import { Card, CardHead, Empty, PageHeader } from '@/components/ui';
import { ChangeRequestRow, type CR } from '@/components/misc-ui';

export const metadata = { title: 'Builder' };
export const dynamic = 'force-dynamic';

export default async function Builder() {
  const u = await pageAccess('demos', 'edit');
  const owner = can(u.role, 'site', 'edit'), full = can(u.role, 'demos', 'full');
  const crs = (await sql`select id, scope, repo, pr_number, pr_url, title, status, preview_url, created_by, created_at from change_requests where ${owner} or scope = 'clients' order by created_at desc limit 20`) as unknown as CR[];
  if (full) await closeOrphans();
  const ready = claudeCodeReady();
  const builds = full ? (await sql`select id, kind, name, folder, model, status, log, result, created_at, session_id, company_id from builds where ${owner} or scope is distinct from 'hq' order by created_at desc limit 20`) as unknown as Build[] : [];
  const live = full ? await liveRepos(owner) : { repos: [], problem: '' };
  return (
    <>
      <PageHeader title="Builder" sub={full ? 'Everything here is done by Claude Code on this computer.' : 'Changes to client projects. Ask Seifo for a new one.'} actions={full && ready ? <TestClaudeCode /> : undefined} />
      {full && !ready && <p className="mb-4 rounded-lg border border-amber-500/30 px-4 py-3 text-sm text-amber-200">Claude Code was not found. The Builder works when the CRM runs on your own computer with Claude Code installed.</p>}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {full && <Card><CardHead title="New site" sub="Built in the Seifo Sites folder" /><NewSite ready={ready} /></Card>}
        {full && (
          <Card>
            <CardHead title="Change a live site" sub="Ends in a pull request. Nothing goes live until you press Publish" />
            {live.repos.length ? <EditSite ready={ready} repos={live.repos} /> : <Empty title="No sites to change" sub={live.problem || 'Connect GitHub in Connections.'} />}
          </Card>
        )}
        {full && <Card><CardHead title="Claude Code's work" /><Builds builds={builds} /></Card>}
        <Card>
          <CardHead title="Change requests" sub="Preview → Publish → (Revert)" />
          {crs.length === 0 ? <Empty title="No changes yet" sub="A change to a live site shows up here when Claude Code has finished it." /> : <ul className="divide-y divide-white/[0.06]">{crs.map((c) => <ChangeRequestRow key={c.id} c={c} canAct />)}</ul>}
        </Card>
      </div>
    </>
  );
}
