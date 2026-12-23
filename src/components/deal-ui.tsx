'use client';
import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { ActionButton, ActionForm } from './action';
import { Modal } from './modal';
import { AmountFields } from './money-ui';
import { Field, Tag } from './ui';
import { dealStatusAction, ownDemoAction, saveDealAction } from '@/actions/work';
import { DEAL_STATUS as STATUS, DEAL_TONE, DETAILS, type DealStatus } from '@/lib/deal-status';
import Link from 'next/link';
import type { Deal } from '@/lib/deals';
import { SITE_KINDS } from '@/lib/payments';
import { fmtDate, money } from '@/lib/util';

/** Everything you agreed with the client, in one form. */
export function DealFields({ d }: { d?: Deal }) {
  const [status, setStatus] = useState<string>(d?.status ?? 'offer'), [kind, setKind] = useState<string>(d?.kind ?? 'shopify');
  return (
    <>
      <div className="sm:col-span-2"><Field label="Name"><input name="name" className="field" required dir="auto" defaultValue={d?.name ?? 'Website'} /></Field></div>
      <Field label="Kind of website"><select name="kind" className="field" value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(SITE_KINDS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field>
      <Field label="Status"><select name="status" className="field" value={status} onChange={(e) => setStatus(e.target.value)}>{Object.entries(STATUS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field>
      {status === 'lost' && <div className="sm:col-span-2"><Field label="Why was it lost"><input name="lost_reason" className="field" dir="auto" defaultValue={d?.lost_reason ?? ''} placeholder="Price, timing, chose somebody else…" /></Field></div>}
      <div className="sm:col-span-2"><Field label="What is included"><textarea name="scope" className="field min-h-[84px]" dir="auto" defaultValue={d?.scope ?? ''} placeholder="Five pages, booking, Arabic and English, one month of changes" /></Field></div>
      <AmountFields name="price" label="Price" amount={d?.price} currency={d?.currency} required={false} />
      <Field label="Deposit you asked for"><input name="deposit" type="number" min="0" step="any" className="field" defaultValue={d?.deposit ?? undefined} /></Field>
      <Field label="Deliver by"><input name="due" type="date" className="field" defaultValue={d?.due ?? ''} /></Field>
      <div className="sm:col-span-2"><Field label="Live site" hint="The finished website"><input name="live_url" className="field" dir="ltr" placeholder="https://" defaultValue={d?.live_url ?? ''} /></Field></div>
      <Field label="GitHub link"><input name="repo_url" className="field" dir="ltr" placeholder="https://github.com/…" defaultValue={d?.repo_url ?? ''} /></Field>
      <Field label="Drive folder"><input name="drive_url" className="field" dir="ltr" placeholder="https://drive.google.com/…" defaultValue={d?.drive_url ?? ''} /></Field>
      {Object.entries(DETAILS).filter(([, x]) => !x.kind || x.kind === kind).map(([k, x]) => <Field key={k} label={x.label}><input name={`d_${k}`} className="field" dir="auto" placeholder={x.eg} defaultValue={d?.details?.[k] ?? ''} /></Field>)}
      <div className="sm:col-span-2"><Field label="Notes"><textarea name="notes" className="field min-h-[60px]" dir="auto" defaultValue={d?.notes ?? ''} /></Field></div>
    </>
  );
}

export function EditDeal({ d, label = 'Edit' }: { d: Deal; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-ghost btn-sm" onClick={() => setOpen(true)}>{label}</button>
      {open && <Modal title={d.company ? `Deal with ${d.company}` : 'Deal'} onClose={() => setOpen(false)}><ActionForm action={saveDealAction} resetOnSuccess={false} onDone={(r) => r.ok && setOpen(false)} className="grid gap-4 sm:grid-cols-2"><input type="hidden" name="id" value={d.id} /><DealFields d={d} /><button className="btn-primary sm:col-span-2">Save</button></ActionForm></Modal>}
    </>
  );
}

const NEXT: Partial<Record<DealStatus, [DealStatus, string]>> = { offer: ['in_progress', 'They accepted'], in_progress: ['review', 'Ready for review'], review: ['delivered', 'Delivered'], delivered: ['handed_over', 'Handed over'] };
/** One deal with its money and its links. `full`: the owner, who sees amounts and edits. */
export function DealView({ d, full, edit, pay }: { d: Deal; full: boolean; edit: boolean; /** The "Add payment" button. */ pay?: React.ReactNode }) {
  const next = NEXT[d.status], done = d.price ? Math.min(100, Math.round((d.paid / d.price) * 100)) : 0;
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 dir="auto" className="text-sm font-semibold"><Link href={`/projects/${d.id}`} className="hover:text-brand-400">{d.name}</Link></h3><p className="mt-0.5 text-xs text-white/60">{SITE_KINDS[d.kind]}</p></div><Tag tone={DEAL_TONE[d.status]}>{STATUS[d.status]}</Tag></div>
      {full && (d.price ? (
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm"><span className="text-lg font-semibold">{money(d.price, d.currency)}</span><span className="text-xs text-white/65">{d.left ? `${money(d.paid, d.currency)} paid, ${money(d.left, d.currency)} left` : 'Fully paid'}</span></div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-blue-500/20" role="img" aria-label={`${done}% paid`}><div className="h-full rounded-full bg-brand" style={{ width: `${done}%` }} /></div>
          {!!d.deposit && d.paid < d.deposit && <p className="mt-1.5 text-xs text-white/60">Deposit asked: {money(d.deposit, d.currency)}</p>}
        </div>
      ) : <p className="text-xs text-white/60">No price yet.{d.paid > 0 && ` ${money(d.paid, d.currency)} paid.`}</p>)}
      {d.scope && <p dir="auto" className="whitespace-pre-wrap text-sm leading-relaxed text-white/75">{d.scope}</p>}
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-white/60">
        {d.due && <div><dt className="inline">Deliver by </dt><dd className={`inline ${d.late ? 'text-red-300' : 'text-white/80'}`}>{d.due}{d.late && ' (late)'}</dd></div>}
        {d.delivered_at && <div><dt className="inline">Delivered </dt><dd className="inline text-white/80">{fmtDate(d.delivered_at)}</dd></div>}
        {d.lost_reason && <div><dt className="inline">Lost because </dt><dd dir="auto" className="inline text-white/80">{d.lost_reason}</dd></div>}
      </dl>
      {d.notes && <p dir="auto" className="whitespace-pre-wrap text-xs leading-relaxed text-white/60">{d.notes}</p>}
      <div className="flex flex-wrap gap-2">
        {([['Live site', d.live_url], ['GitHub', d.repo_url], ['Drive', d.drive_url]] as const).map(([n, u]) => u && <a key={n} href={u} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">{n}<ExternalLink className="h-3 w-3" /></a>)}
        {edit && next && <ActionButton run={() => dealStatusAction(d.id, next[0])}>{next[1]}</ActionButton>}
        {pay}{full && <EditDeal d={d} />}
      </div>
    </div>
  );
}

/** The demo can also be a site you built somewhere else. */
export function OwnDemo({ companyId, url }: { companyId: string; url: string | null }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn-ghost btn-sm" onClick={() => setOpen(true)}>{url ? 'Change my link' : 'Use my own site'}</button>;
  return (
    <ActionForm action={(fd) => ownDemoAction(companyId, fd)} resetOnSuccess={false} onDone={(r) => r.ok && setOpen(false)} className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <div className="min-w-0 flex-1"><Field label="Address of the site you built" hint="Your message keeps its short link, so you still see who opened it. Empty = the demo the CRM built"><input name="url" className="field" dir="ltr" placeholder="https://" defaultValue={url ?? ''} autoFocus /></Field></div>
      <button className="btn-primary btn-sm">Save</button>
    </ActionForm>
  );
}
