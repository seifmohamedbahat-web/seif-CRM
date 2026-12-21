import { Bot, Hammer, Mail, PenLine, Radar, Reply, Send, Wand2 } from 'lucide-react';
import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { getSettings } from '@/lib/settings';
import { activeProvider, model } from '@/lib/llm';
import { has } from '@/lib/env';
import { Card, CardHead, Empty, PageHeader, Pill } from '@/components/ui';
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
  const roster = [
    { icon: Radar, name: 'Lead agent · Email', desc: 'Google Maps → businesses with no website → contact info', ok: has('APIFY_TOKEN'), need: 'APIFY_TOKEN' },
    { icon: Radar, name: 'Lead agent · Instagram', desc: 'Instagram business accounts without a real website', ok: has('APIFY_TOKEN'), need: 'APIFY_TOKEN' },
    { icon: Wand2, name: 'Demo builder', desc: 'Per-lead demo website at /demo/slug, tracks opens', ok: true },
    { icon: PenLine, name: 'Copywriter', desc: 'Email + DM + follow-ups in Egyptian / Gulf Arabic or English', ok: true, note: p === 'template' ? 'template mode' : model(p, 'smart') },
    { icon: Mail, name: 'Cold email outreach', desc: 'Sends approved emails daily, capped, with unsubscribe', ok: !!emailProvider(), need: 'RESEND_API_KEY or SMTP_*' },
    { icon: Send, name: 'Instagram DM outreach', desc: 'Drafts DMs you send by hand (no bulk automation)', ok: true },
    { icon: Reply, name: 'Reply classifier', desc: 'Interested / not now / unsubscribe → stops sequence, drafts reply', ok: true, note: p === 'template' ? 'keyword rules' : model(p, 'fast') },
    { icon: Hammer, name: 'Builder', desc: 'Edits your site via GitHub PR + Vercel preview; builds client sites', ok: has('GITHUB_TOKEN_HQ') || has('GITHUB_TOKEN_CLIENTS'), need: 'GITHUB_TOKEN_HQ' },
  ];
  return (
    <>
      <PageHeader eyebrow="Agents" title="Agent" accent="hub." sub="Run the lead agents, watch their runs, and control the daily automation." actions={<RunPoller active={running} />} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {roster.map((a) => (
          <div key={a.name} className="card p-4">
            <div className="flex items-start justify-between"><a.icon className="h-5 w-5 text-blue-400" /><span className={`h-2 w-2 rounded-full ${a.ok ? 'bg-emerald-400' : 'bg-amber-400'}`} title={a.ok ? 'Ready' : `Needs ${a.need}`} /></div>
            <div className="mt-3 text-sm font-bold">{a.name}</div>
            <p className="mt-1 text-xs leading-relaxed text-muted">{a.desc}</p>
            <div className="mt-3 font-mono text-[10px] uppercase tracking-wider text-white/30">{a.ok ? (a.note ?? 'ready') : `needs ${a.need}`}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {edit && <Card><CardHead num="01" title="Find leads now" sub="Starts an Apify run; results are imported automatically" /><ResearchForm presets={s.research.presets} /></Card>}
        {full && <Card><CardHead num="02" title="Daily pipeline" sub="Research → ingest → demos → drafts → send → brief" /><StageButtons /><div className="border-t border-white/[0.07] px-5 py-3 font-mono text-[11px] text-white/35">LLM: {p === 'template' ? 'template mode (no key)' : `${model(p, 'smart')} · ${model(p, 'code')} · ${model(p, 'fast')}`}</div></Card>}
        {full && <Card className="lg:col-span-2"><CardHead num="03" title="Daily automation" sub="Searches the agents run every day without you" /><AutomationForm initial={s.research} /></Card>}
        <Card className="lg:col-span-2">
          <CardHead num={full ? '04' : '01'} title="Recent runs" right={edit && <ActionButton run={syncRunAction.bind(null, undefined)}>Check now</ActionButton>} />
          {runs.length === 0 ? <Empty title="No runs yet" sub="Start a research run above." /> : (
            <div className="overflow-x-auto"><table className="w-full min-w-[640px]"><thead><tr className="border-b border-white/[0.07]"><th className="th">Agent</th><th className="th">Input</th><th className="th">Result</th><th className="th">Status</th><th className="th">Started</th></tr></thead>
              <tbody className="divide-y divide-white/[0.05]">{runs.map((r) => {
                const i = (r.input ?? {}) as Record<string, string>; const o = (r.output ?? {}) as Record<string, number>;
                return <tr key={r.id}><td className="td font-mono text-xs">{r.agent}</td><td className="td text-xs text-white/60">{i.query ? `${i.query} · ${i.location}` : i.stage ? `stage: ${i.stage}` : '—'}</td>
                  <td className="td text-xs text-white/60">{r.error ? <span className="text-red-300">{r.error.slice(0, 80)}</span> : o.created !== undefined ? `${o.created} new · ${o.updated} known · ${o.skipped} skipped` : '—'}</td>
                  <td className="td"><Pill tone={r.status === 'succeeded' ? 'green' : r.status === 'failed' ? 'red' : 'amber'}>{r.status}</Pill></td><td className="td text-xs text-white/40" title={fmtDate(r.started_at)}>{timeAgo(r.started_at)}</td></tr>;
              })}</tbody></table></div>
          )}
        </Card>
      </div>
    </>
  );
}
