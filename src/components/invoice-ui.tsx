'use client';
import { useState } from 'react';
import { ActionButton, ActionForm } from './action';
import { Modal } from './modal';
import { AmountFields, KindField } from './money-ui';
import { CopyButton } from './work-ui';
import { Field, Tag, type Tone } from './ui';
import { createInvoiceAction } from '@/actions/business';
import { cancelPaymentRequestAction, confirmPaymentRequestAction } from '@/actions/work';
import type { Invoice, InvoiceStatus } from '@/lib/invoices';
import { fmtDate, money } from '@/lib/util';

export const STATE: Record<InvoiceStatus, [string, Tone]> = { paid: ['Paid', 'green'], check: ['Client says paid', 'amber'], unpaid: ['Not paid', 'gray'], late: ['Late', 'red'], cancelled: ['Cancelled', 'gray'] };

export function NewInvoice({ companies, deals, company, deal, label = 'New invoice', className = 'btn-primary btn-sm' }: { companies: { id: string; name: string }[]; deals: { id: string; name: string; company_id: string | null; client: string | null; rest?: number; currency?: string }[]; company?: string; deal?: string; label?: string; className?: string }) {
  const [open, setOpen] = useState(false), [pick, setPick] = useState(deal ?? ''), d = deals.find((x) => x.id === pick), [who, setWho] = useState(company ?? '');
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>{label}</button>
      {open && (
        <Modal title="New invoice" onClose={() => setOpen(false)}>
          <ActionForm action={createInvoiceAction} onDone={(r) => r.ok && setOpen(false)} className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Deal" hint="The client, the kind of website and the money of the deal come from it"><select name="project_id" className="field" value={pick} onChange={(e) => { setPick(e.target.value); const x = deals.find((y) => y.id === e.target.value); if (x?.company_id) setWho(x.company_id); }}><option value="">No deal</option>{deals.map((x) => <option key={x.id} value={x.id}>{x.name}{x.client ? `, ${x.client}` : ''}</option>)}</select></Field></div>
            {d?.company_id ? <input type="hidden" name="company_id" value={d.company_id} /> : <>
              <Field label="Client in the CRM"><select name="company_id" className="field" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Somebody else</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              {!who && <Field label="Name of the client"><input name="client_name" className="field" dir="auto" required /></Field>}
            </>}
            <div className="sm:col-span-2"><Field label="What is it for" hint="Your client sees this"><input name="title" className="field" required dir="auto" defaultValue={d ? `${d.name}, ${d.rest ? 'rest of the price' : 'deposit'}` : ''} key={pick} placeholder="Website deposit" /></Field></div>
            <AmountFields amount={d?.rest} currency={d?.currency} key={`a${pick}`} /><KindField /><Field label="Has to be paid by"><input name="due" type="date" className="field" /></Field>
            <button className="btn-primary sm:col-span-2">Create the invoice</button>
          </ActionForm>
        </Modal>
      )}
    </>
  );
}

export function InvoiceRow({ i, url }: { i: Invoice; url: string }) {
  const [s, tone] = STATE[i.status], open = i.status === 'unpaid' || i.status === 'late' || i.status === 'check';
  return (
    <tr id={i.id} className="target:bg-tint">
      <td className="td whitespace-nowrap font-medium tabular-nums">{i.no}</td>
      <td className="td"><div dir="auto" className="font-medium">{i.client ?? '—'}</div><div dir="auto" className="text-xs text-white/60">{i.title}{i.deal && i.deal !== i.title ? `, ${i.deal}` : ''}</div></td>
      <td className="td whitespace-nowrap text-right font-medium tabular-nums">{money(i.amount, i.currency)}</td>
      <td className="td whitespace-nowrap text-xs text-white/65">{fmtDate(i.issued)}{i.due && <div className={i.status === 'late' ? 'text-red-300' : ''}>by {i.due}</div>}</td>
      <td className="td"><Tag tone={tone}>{s}</Tag>{i.status === 'paid' && <div className="text-xs text-white/60">{fmtDate(i.paid_at)}{i.method ? `, ${i.method}` : ''}</div>}{i.status === 'check' && <div className="text-xs text-white/60">{i.method}, {i.ref}</div>}</td>
      <td className="td"><div className="flex flex-wrap justify-end gap-2">{open && <><CopyButton text={url}>Copy link</CopyButton><ActionButton className="btn-primary btn-sm" confirm="Did you see this money arrive in your own app? This records the payment." run={() => confirmPaymentRequestAction(i.id)}>Paid</ActionButton><ActionButton confirm="Cancel this invoice? The client can no longer use the link." run={() => cancelPaymentRequestAction(i.id)}>Cancel</ActionButton></>}</div></td>
    </tr>
  );
}
