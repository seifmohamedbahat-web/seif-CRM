import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { getSettings } from '@/lib/settings';
import { aiNote, pick } from '@/lib/llm';
import { has } from '@/lib/env';
import { Card, CardHead, Empty, PageHeader, Tag } from '@/components/ui';
import { AutomationForm, RunPoller, StageButtons } from '@/components/agent-hub';
import { ScrapeForm } from '@/components/scrape';
import { claudeCodeReady } from '@/lib/claude-code';
import { ActionButton } from '@/components/action';
import { syncRunAction } from '@/actions/crm';
import { fmtDate, timeAgo } from '@/lib/util';
import { leadSender } from '@/lib/integrations/email';
import { cannotSend } from '@/lib/agents/outreach';

export const metadata = { title: 'Agent hub' };
export const dynamic = 'force-dynamic';

export default async function Agents() {
  const u = await pageAccess('agents', 'view');
  const edit = can(u.role, 'agents', 'edit');
  const full = can(u.role, 'agents', 'full');
  const s = await getSettings();
  const runs = await sql`select id, agent, status, input, output, error, started_at, finished_at, created_by from agent_runs order by started_at desc limit 14`;
  const running = runs.some((r) => r.status === 'running' && (r.agent.startsWith('lead') || r.agent === 'study-and-write'));
  const ai = { smart: pick('smart'), fast: pick('fast') };
  const none = ai.smart.provider === 'template';
  const cc = claudeCodeReady();
  const [block, from] = await Promise.all([cannotSend(), leadSender()]);
  const roster: { name: string; desc: string; ok: boolean; need?: string; note?: string; limited?: boolean }[] = [
    { name: 'Lead agent (Google Business)', desc: 'Google Maps profiles with no website, plus emails from their Facebook pages', ok: has('APIFY_TOKEN'), need: 'APIFY_TOKEN' },
    { name: 'Lead agent (Instagram)', desc: 'Instagram business accounts without a real website', ok: has('APIFY_TOKEN'), need: 'APIFY_TOKEN' },
    { name: 'Lead agent (LinkedIn)', desc: 'LinkedIn company pages with no website', ok: has('APIFY_TOKEN'), need: 'APIFY_TOKEN' },
    { name: 'Study agent', desc: 'Reads what is public about each lead and finds the line to open with', ok: true, limited: none, note: none ? 'Basic facts only until an AI is connected' : `Working on ${ai.smart.model}` },
    { name: 'Demo builder', desc: 'A demo website per lead at its own link, tracks opens', ok: true, limited: !cc, note: cc ? 'Templates at once, Claude Code on request' : 'Templates only: Claude Code was not found' },
    { name: 'Copywriter', desc: 'Email + DM + follow-ups in Egyptian / Gulf Arabic or English', ok: true, limited: none, note: none ? 'Fixed templates until an AI is connected' : `Working on ${ai.smart.model}` },
    { name: 'Cold email outreach', desc: 'Sends approved emails daily, capped, with unsubscribe', ok: !block, need: block?.needs, note: from ? `Writes from ${from.address}` : undefined },
    { name: 'Instagram and LinkedIn messages', desc: 'Drafts messages you send by hand (no bulk automation)', ok: true },
    { name: 'Reply classifier', desc: 'Interested / not now / unsubscribe → stops sequence, drafts reply', ok: true, limited: none, note: none ? 'Keyword rules until an AI is connected' : `Working on ${ai.fast.model}` },
    { name: 'Builder', desc: 'Runs only on Claude Code: builds sites on this computer and changes live sites through GitHub', ok: cc, need: 'Claude Code on this computer', note: cc ? 'Claude Code found on this computer' : undefined },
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

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {edit && <Card><CardHead title="Scrape leads" sub="Results come in by themselves when the search ends" /><div className="p-5"><ScrapeForm ready={has('APIFY_TOKEN')} /></div></Card>}
        {full && <Card><CardHead title="Daily pipeline" sub="Research → ingest → demos → drafts → send → brief" /><StageButtons /><div className="border-t border-white/[0.07] px-5 py-3 font-mono text-xs text-white/60">{none ? 'No AI key yet' : `Writing: ${ai.smart.model}, classifying: ${ai.fast.model}`}{aiNote() && <p className="mt-1.5 font-sans text-amber-200">{aiNote()}</p>}</div></Card>}
        {full && <Card className="lg:col-span-2"><CardHead title="Daily automation" sub="Searches the agents run every day without you" /><AutomationForm initial={s.research} /></Card>}
        <Card className="lg:col-span-2">
          <CardHead title="Recent runs" right={edit && <ActionButton run={syncRunAction.bind(null, undefined)}>Check now</ActionButton>} />
          {runs.length === 0 ? <Empty title="No runs yet" sub="Start a research run above." /> : (
            <div className="overflow-x-auto"><table className="w-full min-w-[640px]"><thead><tr className="border-b border-white/[0.07]"><th className="th">Agent</th><th className="th">Input</th><th className="th">Result</th><th className="th">Status</th><th className="th">Started</th></tr></thead>
              <tbody className="divide-y divide-white/[0.05]">{runs.map((r) => {
                const i = (r.input ?? {}) as Record<string, string>; const o = (r.output ?? {}) as Record<string, number>;
                return <tr key={r.id}><td className="td font-mono text-xs">{r.agent}</td><td className="td text-xs text-white/60">{i.query ? `${i.query}, ${i.location}` : i.leads ? `${i.leads} leads` : i.stage ? `stage: ${i.stage}` : '—'}</td>
                  <td className="td text-xs text-white/60">{r.error ? <span className="text-red-300">{r.error.slice(0, 80)}</span> : o.created !== undefined ? `${o.created} new (${o.with_email ?? 0} with email), ${o.updated} known, ${o.skipped} skipped` : o.emails_found !== undefined ? `${o.emails_found} emails found` : o.studied !== undefined ? `${o.studied} studied and drafted${o.failed ? `, ${o.failed} failed` : ''}` : '—'}</td>
                  <td className="td"><Tag tone={r.status === 'succeeded' ? 'green' : r.status === 'failed' ? 'red' : 'amber'}>{r.status}</Tag></td><td className="td text-xs text-white/60" title={fmtDate(r.started_at)}>{timeAgo(r.started_at)}</td></tr>;
              })}</tbody></table></div>
          )}
        </Card>
      </div>
    </>
  );
}
