'use client';
import { useState } from 'react';
import { deleteExpenseAction, saveRatesAction, saveSubscriptionAction, stopSubscriptionAction, updateExpenseAction } from '@/actions/work';
import type { Subscription } from '@/lib/costs';
import { SITE_KINDS } from '@/lib/payments';
import { money } from '@/lib/util';
import { CURRENCIES } from '@/lib/deal-status';
import { CATEGORIES, categoryLabel } from '@/lib/profit';
import { ActionButton, ActionForm } from './action';
import { Field } from './ui';

export type Expense = { id: string; title: string; category: string; amount: string; currency: string; day: string; note: string | null; direct: boolean; project_id?: string | null; project?: string | null };
export type ProjectChoice = { id: string; name: string; company: string | null; price: number | null; currency: string; cost: number };
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Cairo' });

/** The expense form. The category can be chosen from the list or written by hand. */
export function ExpenseFields({ e, mine = [], projects = [] }: { e?: Expense; mine?: string[]; projects?: ProjectChoice[] }) {
  const [direct, setDirect] = useState(e?.direct ?? false);
  const [touched, setTouched] = useState(!!e);
  const names = [...new Set([...CATEGORIES.map((c) => c.name), ...mine])];
  const list = `cats-${e?.id ?? 'new'}`;
  return (
    <>
      <div className="sm:col-span-2"><Field label="What was it for"><input name="title" className="field" required dir="auto" defaultValue={e?.title} placeholder="Shopify theme, Facebook ads, Vercel…" /></Field></div>
      <Field label="Amount"><input className="field" type="number" min="0.01" step="any" name="amount" required defaultValue={e ? Number(e.amount) : undefined} /></Field>
      <Field label="Currency"><select className="field" name="currency" defaultValue={e?.currency ?? 'EGP'}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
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
            <label key={o.t} className={`cursor-pointer rounded-lg border px-3 py-2.5 text-sm ${direct === o.v ? 'border-blue-500/60 bg-blue-500/10' : 'border-line hover:border-line2'}`}>
              <input type="radio" name="direct" value={o.v ? '1' : '0'} checked={direct === o.v} onChange={() => { setDirect(o.v); setTouched(true); }} className="sr-only" />{o.t}<span className="mt-0.5 block text-xs text-white/55">{o.s}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {direct && <ProjectFields value={e?.project_id ?? ''} projects={projects} />}
      <div className="sm:col-span-2"><Field label="Note"><input name="note" className="field" dir="auto" defaultValue={e?.note ?? ''} /></Field></div>
    </>
  );
}

/** Which project the money was for, and the price you closed it at. A project that is not in Deals yet can be written down here. */
function ProjectFields({ value, projects }: { value: string; projects: ProjectChoice[] }) {
  const [id, setId] = useState(value), p = projects.find((x) => x.id === id);
  return (
    <div className="grid gap-4 rounded-lg border border-line p-4 sm:col-span-2 sm:grid-cols-2">
      <div className="sm:col-span-2"><Field label="Which project"><select name="project" className="field" value={id} onChange={(x) => setId(x.target.value)}><option value="">Not for one project</option>{projects.map((x) => <option key={x.id} value={x.id}>{x.name}{x.company ? `, ${x.company}` : ''}</option>)}<option value="new">New project…</option></select></Field></div>
      {id === 'new' && <><Field label="Name of the project"><input name="project_name" className="field" dir="auto" required /></Field><Field label="Kind of website"><select name="project_kind" className="field" defaultValue="shopify">{Object.entries(SITE_KINDS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field></>}
      {id && <div key={id} className="grid grid-cols-[1fr_100px] gap-2 sm:col-span-2"><Field label="You closed it at" hint={p?.cost ? `${money(p.cost)} spent on it so far` : undefined}><input name="project_price" className="field" type="number" min="0" step="any" defaultValue={p?.price ?? ''} /></Field><Field label="Currency"><select name="project_currency" className="field" defaultValue={p?.currency ?? 'EGP'}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field></div>}
    </div>
  );
}

const SubFields = ({ s }: { s?: Subscription }) => (
  <>
    <div className="sm:col-span-2"><Field label="What is it"><input name="title" className="field" required dir="auto" defaultValue={s?.title} placeholder="Shopify, Canva, a domain…" /></Field></div>
    <Field label="Amount"><input className="field" type="number" min="0.01" step="any" name="amount" required defaultValue={s?.amount} /></Field>
    <Field label="Currency"><select className="field" name="currency" defaultValue={s?.currency ?? 'USD'}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
    <Field label="Renews"><select className="field" name="every" defaultValue={s?.every ?? 'month'}><option value="month">Every month</option><option value="year">Every year</option></select></Field>
    <Field label="Next payment"><input className="field" type="date" name="next" required min={today()} defaultValue={s?.next} /></Field>
  </>
);
/** What is paid again every month or year. Seifo reminds you seven days before. */
export function Subscriptions({ list }: { list: Subscription[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div>
      {list.length > 0 && <ul className="divide-y divide-line">{list.map((s) => (
        <li key={s.id} className={`px-5 py-3 text-sm ${s.active ? '' : 'text-white/55'}`}>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0"><div dir="auto" className="truncate">{s.title}</div><div className={`text-xs ${s.active && s.days <= 7 ? 'text-amber-300' : 'text-white/60'}`}>{s.active ? `${s.days <= 0 ? 'Renews today' : `Renews in ${s.days} ${s.days === 1 ? 'day' : 'days'}`}, ${s.next}` : 'Stopped'}</div></div>
            <div className="flex shrink-0 items-center gap-3"><span className="tabular-nums">{money(s.amount, s.currency)}<span className="text-xs text-white/60"> a {s.every}</span></span><button type="button" className="btn-ghost btn-sm" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? 'Close' : 'Edit'}</button></div>
          </div>
          {open === s.id && <div className="mt-3 rounded-lg border border-line p-4"><ActionForm action={saveSubscriptionAction} resetOnSuccess={false} onDone={(r) => r.ok && setOpen(null)} className="grid gap-4 sm:grid-cols-2"><input type="hidden" name="id" value={s.id} /><SubFields s={s} /><button className="btn-primary sm:col-span-2">Save</button></ActionForm><div className="mt-3"><ActionButton run={() => stopSubscriptionAction(s.id, !s.active)}>{s.active ? 'I cancelled it' : 'Turn on again'}</ActionButton></div></div>}
        </li>
      ))}</ul>}
      <div className="border-t border-line p-5">{open === 'new' ? <ActionForm action={saveSubscriptionAction} onDone={(r) => r.ok && setOpen(null)} className="grid gap-4 sm:grid-cols-2"><SubFields /><button className="btn-primary sm:col-span-2">Add subscription</button></ActionForm> : <button type="button" className="btn-primary btn-sm" onClick={() => setOpen('new')}>Add a subscription</button>}</div>
    </div>
  );
}

export function ExpenseRow({ e, amount, mine, projects }: { e: Expense; amount: string; mine: string[]; projects: ProjectChoice[] }) {
  const [edit, setEdit] = useState(false);
  return (
    <li className="px-5 py-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0"><div dir="auto" className="truncate">{e.title}</div><div dir="auto" className="truncate text-xs text-white/60">{categoryLabel(e.category)}, {e.day}{e.direct && (e.project ? `, for ${e.project}` : ', project cost')}{e.note && `, ${e.note}`}</div></div>
        <div className="flex shrink-0 items-center gap-2"><span className="tabular-nums">{amount}</span><button type="button" className="btn-ghost btn-sm" aria-expanded={edit} onClick={() => setEdit((x) => !x)}>{edit ? 'Close' : 'Edit'}</button></div>
      </div>
      {edit && (
        <div className="mt-3 rounded-lg border border-line p-4">
          <ActionForm action={updateExpenseAction} resetOnSuccess={false} onDone={(r) => r.ok && setEdit(false)} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="id" value={e.id} /><ExpenseFields e={e} mine={mine} projects={projects} />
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
