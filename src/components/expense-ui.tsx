'use client';
import { useState } from 'react';
import { deleteExpenseAction, saveRatesAction, updateExpenseAction } from '@/actions/work';
import { CATEGORIES, categoryLabel } from '@/lib/profit';
import { ActionButton, ActionForm } from './action';
import { Field } from './ui';

export type Expense = { id: string; title: string; category: string; amount: string; currency: string; day: string; note: string | null; direct: boolean };
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Cairo' });

/** The expense form. The category can be chosen from the list or written by hand. */
export function ExpenseFields({ e, mine = [] }: { e?: Expense; mine?: string[] }) {
  const [direct, setDirect] = useState(e?.direct ?? false);
  const [touched, setTouched] = useState(!!e);
  const names = [...new Set([...CATEGORIES.map((c) => c.name), ...mine])];
  const list = `cats-${e?.id ?? 'new'}`;
  return (
    <>
      <div className="sm:col-span-2"><Field label="What was it for"><input name="title" className="field" required dir="auto" defaultValue={e?.title} placeholder="Shopify theme, Facebook ads, Vercel…" /></Field></div>
      <Field label="Amount"><input className="field" type="number" min="0.01" step="any" name="amount" required defaultValue={e ? Number(e.amount) : undefined} /></Field>
      <Field label="Currency"><select className="field" name="currency" defaultValue={e?.currency ?? 'EGP'}>{['EGP', 'USD', 'EUR', 'SAR', 'AED', 'USDT'].map((c) => <option key={c}>{c}</option>)}</select></Field>
      <Field label="Category" hint="Choose one or write your own">
        <input name="category" className="field" dir="auto" list={list} autoComplete="off" defaultValue={e ? categoryLabel(e.category) : ''} placeholder="Choose or write"
          onChange={(x) => { const c = CATEGORIES.find((k) => k.name.toLowerCase() === x.target.value.trim().toLowerCase()); if (c && !touched) setDirect(c.direct); }} />
        <datalist id={list}>{names.map((n) => <option key={n} value={n} />)}</datalist>
      </Field>
      <Field label="Date"><input name="date" type="date" className="field" defaultValue={e?.day ?? today()} max={today()} required /></Field>
      <fieldset className="sm:col-span-2">
        <legend className="mb-1.5 text-xs text-white/65">Which kind of cost</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {[{ v: false, t: 'Running cost', s: 'You pay it with or without clients. Comes off net profit' }, { v: true, t: 'Project cost', s: 'You paid it to deliver a client’s work. Comes off gross profit' }].map((o) => (
            <label key={o.t} className={`cursor-pointer rounded-lg border px-3 py-2.5 text-sm ${direct === o.v ? 'border-blue-500/60 bg-blue-500/10' : 'border-white/10 hover:border-white/25'}`}>
              <input type="radio" name="direct" value={o.v ? '1' : '0'} checked={direct === o.v} onChange={() => { setDirect(o.v); setTouched(true); }} className="sr-only" />{o.t}<span className="mt-0.5 block text-xs text-white/55">{o.s}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="sm:col-span-2"><Field label="Note"><input name="note" className="field" dir="auto" defaultValue={e?.note ?? ''} /></Field></div>
    </>
  );
}

export function ExpenseRow({ e, amount, mine }: { e: Expense; amount: string; mine: string[] }) {
  const [edit, setEdit] = useState(false);
  return (
    <li className="px-5 py-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0"><div dir="auto" className="truncate">{e.title}</div><div dir="auto" className="truncate text-xs text-white/60">{categoryLabel(e.category)}, {e.day}{e.direct && ', project cost'}{e.note && `, ${e.note}`}</div></div>
        <div className="flex shrink-0 items-center gap-2"><span className="tabular-nums">{amount}</span><button type="button" className="btn-ghost btn-sm" aria-expanded={edit} onClick={() => setEdit((x) => !x)}>{edit ? 'Close' : 'Edit'}</button></div>
      </div>
      {edit && (
        <div className="mt-3 rounded-lg border border-white/[0.08] p-4">
          <ActionForm action={updateExpenseAction} resetOnSuccess={false} onDone={(r) => r.ok && setEdit(false)} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="id" value={e.id} /><ExpenseFields e={e} mine={mine} />
            <button className="btn-primary sm:col-span-2">Save</button>
          </ActionForm>
          <div className="mt-3"><ActionButton confirm={`Delete “${e.title}”? This cannot be undone.`} run={() => deleteExpenseAction(e.id)}>Delete</ActionButton></div>
        </div>
      )}
    </li>
  );
}

/** Rates the owner types, so profit in several currencies can also be shown as one number. */
/** `own` = what you typed. `auto` = the free daily list, used while the box is empty. */
export function RatesForm({ currencies, own, auto }: { currencies: string[]; own: Record<string, number>; auto: Record<string, number> }) {
  return (
    <ActionForm action={saveRatesAction} resetOnSuccess={false} className="flex flex-wrap items-end gap-3">
      {currencies.map((c) => <label key={c} className="flex items-center gap-2 text-sm">1 {c} =<input name={c} className="field w-28" type="number" min="0" step="any" defaultValue={own[c] || ''} placeholder={auto[c] ? String(auto[c]) : undefined} aria-label={`EGP for one ${c}`} />EGP</label>)}
      <button className="btn-ghost btn-sm">Save rates</button>
    </ActionForm>
  );
}
