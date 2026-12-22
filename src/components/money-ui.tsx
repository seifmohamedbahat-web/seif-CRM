'use client';
import { useState } from 'react';
import { ActionButton, ActionForm } from './action';
import { Modal } from './modal';
import { Field, Tag } from './ui';
import { addArrivalAction, deletePaymentAction, ignoreArrivalAction, refreshIncomeAction, removeWalletAction, saveWalletAction, updatePaymentAction } from '@/actions/work';
import { CURRENCIES } from '@/lib/deal-status';
import { MONEY_FROM } from '@/lib/payments';

export const METHODS = ['InstaPay', 'Vodafone Cash', 'Telda', 'Crypto wallet', 'Bank account (EUR)', 'Bank account (USD)', 'Bank account (GBP)', 'Bank transfer', 'Cash', 'PayPal', 'Cal.com'];
export const cairoDay = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Cairo' });

export const SourceField = ({ value = 'website_custom', onChange }: { value?: string; onChange?: (v: string) => void }) => (
  <Field label="Where it came from"><select name="source" className="field" defaultValue={value} onChange={(e) => onChange?.(e.target.value)}>{Object.entries(MONEY_FROM).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field>
);
export const AmountFields = ({ amount, currency = 'EGP', name = 'amount', label = 'Amount', required = true }: { amount?: number | null; currency?: string | null; name?: string; label?: string; required?: boolean }) => (
  <div className="grid grid-cols-[1fr_100px] gap-2 sm:col-span-2">
    <Field label={label}><input className="field" type="number" min={required ? '0.01' : '0'} step="any" name={name} required={required} defaultValue={amount ?? undefined} /></Field>
    <Field label="Currency"><select className="field" name="currency" defaultValue={currency ?? 'EGP'}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
  </div>
);
export const MethodField = ({ value }: { value?: string | null }) => (
  <Field label="Paid with"><select name="method" className="field" defaultValue={value ?? ''}><option value="">Not set</option>{[...new Set([...METHODS, ...(value ? [value] : [])])].map((m) => <option key={m}>{m}</option>)}</select></Field>
);
export const KindField = ({ value = 'deposit' }: { value?: string }) => <Field label="Type"><select name="kind" className="field" defaultValue={value}><option value="deposit">Deposit</option><option value="balance">Final payment</option><option value="other">Other</option></select></Field>;

export const RefreshIncome = () => <ActionButton run={refreshIncomeAction}>Refresh commissions and rates</ActionButton>;

/** Money that arrived. You say where it came from before it counts. */
export function ArrivalButtons({ id, request }: { id: string; request: { id: string; title: string } | null }) {
  const [source, setSource] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-2">
      {request && <ActionButton className="btn-primary btn-sm" run={() => addArrivalAction(id, request.id)}>It pays this link</ActionButton>}
      <select aria-label="Where it came from" className="field w-auto py-1.5 text-xs" value={source} onChange={(e) => setSource(e.target.value)}><option value="">Where is it from?</option>{Object.entries(MONEY_FROM).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
      {source && <ActionButton className={request ? 'btn-ghost btn-sm' : 'btn-primary btn-sm'} run={() => addArrivalAction(id, null, source)}>Add as income</ActionButton>}
      <ActionButton run={() => ignoreArrivalAction(id)}>Not income</ActionButton>
    </div>
  );
}

export type PaymentEdit = { id: string; amount: number; currency: string; source: string; kind: string; method: string | null; note: string | null; day: string; project_id: string | null };
/** `deals`: the deals of the same client, so a payment can be moved to the right one. */
export function EditPayment({ p, deals }: { p: PaymentEdit; deals: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-ghost btn-sm" onClick={() => setOpen(true)}>Edit</button>
      {open && (
        <Modal title="Edit payment" onClose={() => setOpen(false)}>
          <ActionForm action={updatePaymentAction} resetOnSuccess={false} onDone={(r) => r.ok && setOpen(false)} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="id" value={p.id} />
            <AmountFields amount={p.amount} currency={p.currency} />
            <SourceField value={p.source} /><KindField value={p.kind} />
            {deals.length > 0 && <div className="sm:col-span-2"><Field label="Deal"><select name="project_id" className="field" defaultValue={p.project_id ?? ''}><option value="">No deal</option>{deals.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field></div>}
            <MethodField value={p.method} /><Field label="Date"><input name="date" type="date" className="field" defaultValue={p.day} max={cairoDay()} required /></Field>
            <div className="sm:col-span-2"><Field label="Note"><input name="note" className="field" dir="auto" defaultValue={p.note ?? ''} /></Field></div>
            <button className="btn-primary sm:col-span-2">Save</button>
          </ActionForm>
          <div className="mt-3"><ActionButton confirm="Delete this payment? This cannot be undone." run={() => deletePaymentAction(p.id)} onDone={(r) => r.ok && setOpen(false)}>Delete</ActionButton></div>
        </Modal>
      )}
    </>
  );
}

/** Trust Wallet: the public address is all it needs. */
export function WalletBox({ wallets }: { wallets: { id: string; label: string; value: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={wallets.length ? 'btn-ghost btn-sm' : 'btn-primary btn-sm'} onClick={() => setOpen(true)}>{wallets.length ? 'Addresses' : 'Add my address'}</button>
      {open && (
        <Modal title="Trust Wallet" onClose={() => setOpen(false)}>
          <div className="space-y-5 text-sm">
            <p className="text-white/70">In Trust Wallet press Receive, choose the coin, then Copy. Paste the address here. The CRM only looks at what arrives there, it can never move anything.</p>
            {wallets.length > 0 && <ul className="divide-y divide-line rounded-lg border border-line">{wallets.map((w) => <li key={w.id} className="flex items-center justify-between gap-3 px-4 py-3"><div className="min-w-0"><div className="text-xs text-white/60">{w.label}</div><div className="truncate font-mono text-xs" dir="ltr" title={w.value}>{w.value.slice(0, 8)}…{w.value.slice(-6)}</div></div><ActionButton confirm="Remove this address? Payments you already added stay." run={() => removeWalletAction(w.id)}>Remove</ActionButton></li>)}</ul>}
            <ActionForm action={saveWalletAction} className="space-y-3" onDone={(r) => r.ok && setOpen(false)}>
              <Field label="Wallet address" hint="Starts with 0x (USDT, USDC), T (USDT on TRON) or bc1 (Bitcoin). Clients also see it on your payment links."><input name="address" className="field font-mono" dir="ltr" autoComplete="off" spellCheck={false} required placeholder="0x…" /></Field>
              <Tag tone="amber">Never paste the secret phrase (12 or 24 words), here or anywhere else.</Tag>
              <button className="btn-primary w-full">Save address</button>
            </ActionForm>
          </div>
        </Modal>
      )}
    </>
  );
}
