'use client';
import { useState } from 'react';
import { ActionButton, ActionForm } from './action';
import { Field } from './ui';
import { useToast } from './toast';
import { addArrivalAction, cancelMeetingAction, checkWalletsAction, ignoreArrivalAction, cancelPaymentRequestAction, confirmPaymentRequestAction, followupDoneAction, savePayMethodsAction, setClientAction, snoozeFollowupAction, submitPaymentAction, syncCalendarAction } from '@/actions/work';
import { PAY_TYPES, type PayMethod, type PayType } from '@/lib/payments';

export const FollowupButtons = ({ id }: { id: string }) => (
  <div className="flex gap-2"><ActionButton className="btn-primary btn-sm" run={() => followupDoneAction(id, true)}>Done</ActionButton><ActionButton run={() => snoozeFollowupAction(id, 1)}>Tomorrow</ActionButton><ActionButton run={() => snoozeFollowupAction(id, 7)}>Next week</ActionButton></div>
);
export const ClientToggle = ({ id, on }: { id: string; on: boolean }) => <ActionButton run={() => setClientAction(id, !on)}>{on ? 'Move back to leads' : 'Make client'}</ActionButton>;
export const SyncCalendar = () => <ActionButton run={syncCalendarAction}>Sync Google Calendar</ActionButton>;
export const CancelMeeting = ({ id }: { id: string }) => <ActionButton confirm="Cancel this meeting? If it is on Google Calendar the guest is told." run={() => cancelMeetingAction(id)}>Cancel</ActionButton>;

export function CopyButton({ text, children = 'Copy' }: { text: string; children?: React.ReactNode }) {
  const toast = useToast();
  return <button type="button" className="btn-ghost btn-sm" onClick={() => navigator.clipboard.writeText(text).then(() => toast('Copied'), () => toast('Could not copy', false))}>{children}</button>;
}

export function RequestButtons({ id, url }: { id: string; url: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      <CopyButton text={url}>Copy link</CopyButton>
      <ActionButton className="btn-primary btn-sm" confirm="Did you see this money arrive in your own app? This records the payment." run={() => confirmPaymentRequestAction(id)}>Money arrived</ActionButton>
      <ActionButton confirm="Close this link? The client can no longer use it." run={() => cancelPaymentRequestAction(id)}>Close</ActionButton>
    </div>
  );
}

export const CheckWallets = () => <ActionButton run={checkWalletsAction}>Check wallets now</ActionButton>;
export function ArrivalButtons({ id, request }: { id: string; request: { id: string; title: string } | null }) {
  return (
    <div className="flex flex-wrap gap-2">
      {request && <ActionButton className="btn-primary btn-sm" run={() => addArrivalAction(id, request.id)}>It pays this link</ActionButton>}
      <ActionButton className={request ? 'btn-ghost btn-sm' : 'btn-primary btn-sm'} run={() => addArrivalAction(id, null)}>{request ? 'Other income' : 'Add as income'}</ActionButton>
      <ActionButton run={() => ignoreArrivalAction(id)}>Not income</ActionButton>
    </div>
  );
}

export function PayMethods({ initial }: { initial: PayMethod[] }) {
  const [list, setList] = useState(initial);
  const set = (i: number, p: Partial<PayMethod>) => setList((l) => l.map((m, k) => (k === i ? { ...m, ...p } : m)));
  return (
    <div className="space-y-4 p-5">
      {list.length === 0 && <p className="text-sm text-muted">Add InstaPay, Vodafone Cash, Telda, a crypto wallet or a bank account. Clients see them on your payment links.</p>}
      {list.map((m, i) => (
        <div key={m.id} className="grid gap-3 border-b border-white/[0.07] pb-4 sm:grid-cols-2">
          <Field label="Method"><select className="field" value={m.type} onChange={(e) => set(i, { type: e.target.value as PayType })}>{Object.entries(PAY_TYPES).map(([k, t]) => <option key={k} value={k}>{t.name}</option>)}</select></Field>
          <Field label={m.type === 'crypto' ? 'Coin and network' : 'Name on the account'}><input className="field" value={m.label} onChange={(e) => set(i, { label: e.target.value })} placeholder={m.type === 'crypto' ? 'USDT on TRC20' : ''} /></Field>
          <div className="sm:col-span-2"><Field label={PAY_TYPES[m.type].field} hint={PAY_TYPES[m.type].hint}><input className="field" dir="ltr" autoComplete="off" spellCheck={false} value={m.value} onChange={(e) => set(i, { value: e.target.value })} /></Field></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={m.enabled} onChange={(e) => set(i, { enabled: e.target.checked })} />Show to clients</label>
          <button type="button" className="btn-ghost btn-sm justify-self-start sm:justify-self-end" onClick={() => setList((l) => l.filter((_, k) => k !== i))}>Remove</button>
        </div>
      ))}
      <div className="flex gap-2">
        <button type="button" className="btn-ghost btn-sm" onClick={() => setList((l) => [...l, { id: crypto.randomUUID(), type: 'instapay', label: '', value: '', note: '', enabled: true }])}>Add method</button>
        <ActionButton className="btn-primary btn-sm" run={() => savePayMethodsAction(list)}>Save methods</ActionButton>
      </div>
    </div>
  );
}

/** What the client sees on /pay/<token>. */
export function PayForm({ token, methods }: { token: string; methods: PayMethod[] }) {
  const [id, setId] = useState(methods[0]?.id);
  const m = methods.find((x) => x.id === id);
  return (
    <ActionForm action={(fd) => submitPaymentAction(token, fd)} className="space-y-5">
      <fieldset>
        <legend className="mb-2 text-sm text-white/60">How do you want to pay?</legend>
        <div className="space-y-2">{methods.map((x) => <label key={x.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-white/10 px-4 py-3 text-sm has-[:checked]:border-blue-500"><input type="radio" name="method" value={x.id} checked={id === x.id} onChange={() => setId(x.id)} />{PAY_TYPES[x.type].name}{x.type === 'crypto' && x.label ? ` (${x.label})` : ''}</label>)}</div>
      </fieldset>
      {m && (
        <div className="space-y-2 rounded-lg bg-white/[0.04] p-4">
          {m.label && m.type !== 'crypto' && <div className="text-sm text-white/60">{m.label}</div>}
          <div className="break-all font-mono text-sm" dir="ltr">{m.value}</div>
          <div className="flex gap-2"><CopyButton text={m.value} />{/^https:\/\//.test(m.value) && <a href={m.value} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">Open</a>}</div>
          {m.type === 'crypto' && <p className="text-xs text-amber-300">Send only {m.label || 'the coin and network agreed with Seif'}. Anything sent on another network is lost.</p>}
        </div>
      )}
      <Field label="After you pay: transaction number, or the name you paid from"><input name="ref" className="field" required maxLength={120} dir="auto" /></Field>
      <button className="btn-primary w-full">I have paid</button>
    </ActionForm>
  );
}
