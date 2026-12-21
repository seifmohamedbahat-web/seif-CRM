import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { getSettings } from '@/lib/settings';
import { activeProvider, model } from '@/lib/llm';
import { has } from '@/lib/env';
import { Card, CardHead, Empty, PageHeader, Pill } from '@/components/ui';
import { SeifoConsole } from '@/components/seifo-console';
import { ChangeRequestRow, type CR } from '@/components/misc-ui';

export const metadata = { title: 'Builder' };
export const dynamic = 'force-dynamic';

export default async function Builder() {
  const u = await pageAccess('demos', 'edit');
  const s = await getSettings();
  const owner = can(u.role, 'site', 'edit');
  const crs = (await sql`select id, scope, repo, pr_number, pr_url, title, status, preview_url, created_by, created_at from change_requests where ${owner} or scope = 'clients' order by created_at desc limit 20`) as unknown as CR[];
  const provider = activeProvider();
  return (
    <>
      <PageHeader eyebrow="Agents" title="Builder" accent="agent." sub={owner ? 'Talk to it to edit your portfolio or build a client site. Every code change is a pull request with a Vercel preview — nothing goes live until you hit Publish.' : 'Create demos and edit client projects. Your role cannot touch the main site.'} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Pill tone={provider === 'template' ? 'amber' : 'green'}>AI: {provider === 'template' ? 'no Claude key, chat is limited' : provider === 'anthropic' ? model(provider, 'code') : provider}</Pill>
        {owner && <Pill tone={has('GITHUB_TOKEN_HQ') && s.site.repo ? 'green' : 'amber'}>My site: {s.site.repo || 'set repo in Brand & site'}</Pill>}
        <Pill tone={has('GITHUB_TOKEN_CLIENTS') && s.clients.org ? 'green' : 'amber'}>Clients org: {s.clients.org || 'not set'}</Pill>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card className="overflow-hidden"><SeifoConsole mode="page" name="Builder" provider={provider} builder /></Card>
        <Card className="h-fit">
          <CardHead num="01" title="Change requests" sub="Preview → Publish → (Revert)" />
          {crs.length === 0 ? <Empty title="No changes yet" sub={owner ? 'Try: “Change the hero headline on my portfolio to …”' : 'Try: “Create the client project for <lead>”'} /> : <ul className="divide-y divide-white/[0.06]">{crs.map((c) => <ChangeRequestRow key={c.id} c={c} canAct />)}</ul>}
        </Card>
      </div>
    </>
  );
}
