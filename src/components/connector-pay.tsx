'use client';
import { useState } from 'react';
import { ActionForm } from './action';
import { Field } from './ui';
import { payConnectorAction } from '@/actions/business';
import type { ConnectorPayment } from '@/lib/connector-costs';
import { CURRENCIES } from '@/lib/deal-status';
import { fmtDate, money } from '@/lib/util';

/** What was paid for one connector, and a form to write down a new payment. */
export function ConnPayments({ id, name, history }: { id: string; name: string; history: ConnectorPayment[] }) {
  const [open, setOpen] = useState(false), [adding, setAdding] = useState(false), paid = history.filter((h) => !h.used), total = Object.entries(Object.groupBy(paid, (h) => h.currency)).map(([c, l]) => money(l!.reduce((n, h) => n + h.amount, 0), c)).join(' + ');
  return (
    <div className="mt-3 sm:ml-[3.25rem]">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="text-xs text-brand-400 hover:underline">{open ? 'Hide payments' : history.length ? `Payments (${history.length})${total ? `, ${total} so far` : ''}` : 'Payments'}</button>
      {open && (
        <div className="mt-2 max-w-2xl rounded-xl border border-line p-4">
          {history.length ? <ul className="divide-y divide-line text-sm">{history.map((h) => <li key={h.id} className="flex flex-wrap items-center gap-x-4 gap-y-0.5 py-2"><span className="w-24 shrink-0 text-xs text-white/60">{fmtDate(h.at)}</span><span dir="auto" className="min-w-0 flex-1">{h.title}{h.note && <span className="text-xs text-white/55">, {h.note}</span>}</span><span className="tabular-nums">{money(h.amount, h.currency)}</span></li>)}</ul> : <p className="text-sm text-white/60">Nothing paid yet. Every connector here is free, or has free credits.</p>}
          {!adding ? <button type="button" className="btn-ghost btn-sm mt-3" onClick={() => setAdding(true)}>I paid for {name.replace(/ \(.*/, '')}</button> : (
            <ActionForm action={payConnectorAction} onDone={(r) => r.ok && setAdding(false)} className="mt-4 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={id} /><input type="hidden" name="name" value={name.replace(/ \(.*/, '')} />
              <div className="grid grid-cols-[1fr_100px] gap-2"><Field label="Amount"><input name="amount" type="number" min="0.01" step="any" className="field" required autoFocus /></Field><Field label="Currency"><select name="currency" className="field" defaultValue="USD">{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field></div>
              <Field label="Date"><input name="date" type="date" className="field" defaultValue={new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Cairo' })} /></Field>
              <Field label="How often"><select name="every" className="field" defaultValue="once"><option value="once">Once</option><option value="month">Every month</option><option value="year">Every year</option></select></Field>
              <Field label="Note"><input name="note" className="field" dir="auto" placeholder="Credit, plan…" /></Field>
              <p className="text-xs text-white/55 sm:col-span-2">It is also written in Expenses, and a payment that repeats gets its reminder 7 days before.</p>
              <button className="btn-primary btn-sm sm:col-span-2 sm:w-fit">Save</button>
            </ActionForm>
          )}
        </div>
      )}
    </div>
  );
}
