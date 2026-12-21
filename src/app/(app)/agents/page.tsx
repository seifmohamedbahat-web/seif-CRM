import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { getSettings } from '@/lib/settings';
import { activeProvider, model } from '@/lib/llm';
import { has } from '@/lib/env';
import { Card, CardHead, Empty, PageHeader, Tag } from '@/components/ui';
import { AutomationForm, ResearchForm, RunPoller, StageButtons } from '@/components/agent-hub';
import { ActionButton } from '@/components/action';
import { syncRunAction } from '@/actions/crm';
import { fmtDate, timeAgo } from '@/lib/util';
import { emailProvider } from '@/lib/integrations/email';

export const metadata = { title: 'Agent hub' };
export const dynamic = 'force-dynamic';

export default async function Agents() {
  const u = await pageAccess('agents', 'view');
  const edit = can(u.role, 'agents', 'edit');
  const full = can(u.role, 'agents', 'full');
  const s = await getSettings();
  const runs = await sql`select id, agent, status, input, output, error, started_at, finished_at, created_by from agent_runs order by started_at desc limit 14`;
  const running = runs.some((r) => r.status === 'running' && r.agent.startsWith('lead'));
  const p = activeProvider();
  const roster: { name: string; desc: string; ok: boolean; need?: string; note?: string; limited?: boolean }[] = [
    { name: 'Lead agent (Google Maps)', desc: 'Google Maps → businesses with no website → contact info', ok: has('APIFY_TOKEN'), need: 'APIFY_TOKEN' },
    { name: 'Lead agent (Instagram)', desc: 'Instagram business accounts without a real website', ok: has('APIFY_TOKEN'), need: 'APIFY_TOKEN' },
    { name: 'Demo builder', desc: 'Per-lead demo website at /demo/slug, tracks opens', ok: true },
    { name: 'Copywriter', desc: 'Email + DM + follow-ups in Egyptian / Gulf Arabic or English', ok: true, limited: p === 'template', note: p === 'template' ? 'Fixed templates until Claude is connected' : `Working on ${model(p, 'smart')}` },
    { name: 'Cold email outreach', desc: 'Sends approved emails daily, capped, with unsubscribe', ok: !!emailProvider(), need: 'RESEND_API_KEY or SMTP_*' },
    { name: 'Instagram DM outreach', desc: 'Drafts DMs you send by hand (no bulk automation)', ok: true },
    { name: 'Reply classifier', desc: 'Interested / not now / unsubscribe → stops sequence, drafts reply', ok: true, limited: p === 'template', note: p === 'template' ? 'Keyword rules until Claude is connected' : `Working on ${model(p, 'fast')}` },
    { name: 'Builder', desc: 'Edits your site via GitHub PR + Vercel preview; builds client sites', ok: has('GITHUB_TOKEN_HQ') || has('GITHUB_TOKEN_CLIENTS'), need: 'GITHUB_TOKEN_HQ' },
  ];
  return (
    <>
      <PageHeader title="Agent hub" sub="Run the lead agents, watch their runs, and control the daily automation." actions={<RunPoller active={running} />} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {roster.map((a) => (
          <div key={a.name} className="card p-4">
            <div className="text-sm font-medium">{a.name}</div>
            <p className="mt-1 text-xs leading-relaxed text-muted">{a.desc}</p>
            <div className="mt-3"><Tag className="!whitespace-normal" tone={a.ok ? (a.limited ? 'amber' : 'green') : 'red'}>{a.ok ? (a.note ?? 'Ready') : `Not working yet, needs ${a.need}`}</Tag></div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {edit && <Card><CardHead title="Find leads now" sub="Starts an Apify run; results are imported automatically" /><ResearchForm presets={s.research.presets} /></Card>}
        {full && <Card><CardHead title="Daily pipeline" sub="Research → ingest → demos → drafts → send → brief" /><StageButtons /><div className="border-t border-white/[0.07] px-5 py-3 font-mono text-xs text-white/60">LLM: {p === 'template' ? 'template mode (no key)' : `${model(p, 'smart')} · ${model(p, 'code')} · ${model(p, 'fast')}`}</div></Card>}
        {full && <Card className="lg:col-span-2"><CardHead title="Daily automation" sub="Searches the agents run every day without you" /><AutomationForm initial={s.research} /></Card>}
        <Card className="lg:col-span-2">
          <CardHead title="Recent runs" right={edit && <ActionButton run={syncRunAction.bind(null, undefined)}>Check now</ActionButton>} />
          {runs.length === 0 ? <Empty title="No runs yet" sub="Start a research run above." /> : (
            <div className="overflow-x-auto"><table className="w-full min-w-[640px]"><thead><tr className="border-b border-white/[0.07]"><th className="th">Agent</th><th className="th">Input</th><th className="th">Result</th><th className="th">Status</th><th className="th">Started</th></tr></thead>
              <tbody className="divide-y divide-white/[0.05]">{runs.map((r) => {
                const i = (r.input ?? {}) as Record<string, string>; const o = (r.output ?? {}) as Record<string, number>;
                return <tr key={r.id}><td className="td font-mono text-xs">{r.agent}</td><td className="td text-xs text-white/60">{i.query ? `${i.query} · ${i.location}` : i.stage ? `stage: ${i.stage}` : '—'}</td>
                  <td className="td text-xs text-white/60">{r.error ? <span className="text-red-300">{r.error.slice(0, 80)}</span> : o.created !== undefined ? `${o.created} new · ${o.updated} known · ${o.skipped} skipped` : '—'}</td>
                  <td className="td"><Tag tone={r.status === 'succeeded' ? 'green' : r.status === 'failed' ? 'red' : 'amber'}>{r.status}</Tag></td><td className="td text-xs text-white/60" title={fmtDate(r.started_at)}>{timeAgo(r.started_at)}</td></tr>;
              })}</tbody></table></div>
          )}
        </Card>
      </div>
    </>
  );
}
