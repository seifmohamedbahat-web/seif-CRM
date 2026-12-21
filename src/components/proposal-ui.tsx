'use client';
import { Copy } from 'lucide-react';
import { ActionButton, ActionForm } from './action';
import { Field, Pill } from './ui';
import { useToast } from './toast';
import { proposalStatusAction, writeProposalAction } from '@/actions/crm';

export function ProposalForm() {
  return (
    <ActionForm action={writeProposalAction} className="space-y-4 p-5">
      <div className="grid grid-cols-2 gap-3"><Field label="Platform"><select name="platform" className="field"><option value="upwork">Upwork</option><option value="fiverr">Fiverr</option></select></Field><Field label="Budget (optional)"><input name="budget" className="field" placeholder="$300–500" /></Field></div>
      <Field label="Job text"><textarea name="job_text" required className="field min-h-[180px]" dir="auto" placeholder="Paste the full job post…" /></Field>
      <Field label="Screening questions (optional)"><textarea name="questions" className="field min-h-[70px]" dir="auto" /></Field>
      <button className="btn-primary w-full">Write proposal</button>
      <p className="text-[11px] text-white/35">The agent only drafts. You copy it and submit it yourself — bots get banned on Upwork and Fiverr.</p>
    </ActionForm>
  );
}

export type Prop = { id: string; platform: string; job_title: string | null; proposal: string | null; fiverr_version: string | null; screening_answers: string | null; status: string; created_at: string };
export function ProposalCard({ p }: { p: Prop }) {
  const toast = useToast();
  const copy = (t: string | null, l: string) => { navigator.clipboard?.writeText(t ?? ''); toast(`${l} copied`); };
  return (
    <li className="space-y-3 px-5 py-5">
      <div className="flex flex-wrap items-center gap-2"><span dir="auto" className="text-sm font-bold">{p.job_title || 'Proposal'}</span><Pill tone="blue">{p.platform}</Pill><Pill tone={p.status === 'won' ? 'green' : p.status === 'lost' ? 'red' : p.status === 'sent' || p.status === 'replied' ? 'amber' : 'gray'}>{p.status}</Pill></div>
      <div className="rounded-xl border border-white/[0.07] bg-black/30 p-4"><p dir="auto" className="whitespace-pre-wrap text-sm leading-relaxed text-white/75">{p.proposal}</p></div>
      {p.fiverr_version && <details className="text-xs"><summary className="cursor-pointer font-semibold text-white/60">Short version (Fiverr)</summary><p dir="auto" className="mt-2 whitespace-pre-wrap leading-relaxed text-white/60">{p.fiverr_version}</p></details>}
      {p.screening_answers && <details className="text-xs"><summary className="cursor-pointer font-semibold text-white/60">Screening answers</summary><p dir="auto" className="mt-2 whitespace-pre-wrap leading-relaxed text-white/60">{p.screening_answers}</p></details>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-ghost btn-sm" onClick={() => copy(p.proposal, 'Proposal')}><Copy className="h-3.5 w-3.5" />Copy</button>
        {p.fiverr_version && <button className="btn-ghost btn-sm" onClick={() => copy(p.fiverr_version, 'Short version')}><Copy className="h-3.5 w-3.5" />Copy short</button>}
        {(['sent', 'replied', 'won', 'lost'] as const).filter((s) => s !== p.status).map((s) => <ActionButton key={s} run={() => proposalStatusAction(p.id, s)}>{s}</ActionButton>)}
      </div>
    </li>
  );
}
