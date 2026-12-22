'use client';
import { useState } from 'react';
import { ActionButton, ActionForm } from './action';
import { Field } from './ui';
import { useToast } from './toast';
import { cancelMeetingAction, checkWalletsAction, cancelPaymentRequestAction, confirmPaymentRequestAction, followupDoneAction, savePayMethodsAction, setClientAction, snoozeFollowupAction, submitPaymentAction, syncCalendarAction } from '@/actions/work';
import { BANK_FIELDS, bankLines, CURRENCIES_OF_BANKS, isAbroad, PAY_TYPES, payName, type PayMethod, type PayType } from '@/lib/payments';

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
/** The owner's payment methods, one box each. The clients abroad and the ones in Egypt pay in different ways. */
export function PayMethods({ initial }: { initial: PayMethod[] }) {
  const [list, setList] = useState(initial);
  const set = (id: string, p: Partial<PayMethod>) => setList((l) => l.map((m) => (m.id === id ? { ...m, ...p } : m)));
  const add = (type: PayType, currency?: string) => setList((l) => [...l, { id: crypto.randomUUID(), type, label: '', value: '', note: '', enabled: true, ...(currency && { bank: { currency } }) }]);
  const box = (m: PayMethod) => {
    const kind = m.bank && CURRENCIES_OF_BANKS[m.bank.currency];
    return (
      <div key={m.id} className="grid gap-3 rounded-lg border border-line p-4 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-3 sm:col-span-2"><h4 className="text-sm font-semibold">{kind ? kind.name : PAY_TYPES[m.type].name}</h4><button type="button" className="btn-ghost btn-sm" onClick={() => setList((l) => l.filter((x) => x.id !== m.id))}>Remove</button></div>
        {m.bank && kind ? [...kind.needs, ...kind.also].map((f) => (
          <Field key={f} label={kind.needs.includes(f) ? BANK_FIELDS[f] : `${BANK_FIELDS[f]} (optional)`}><input className="field" dir={f === 'holder' || f === 'bank' || f === 'address' ? 'auto' : 'ltr'} autoComplete="off" spellCheck={false} value={m.bank![f] ?? ''} onChange={(e) => set(m.id, { bank: { ...m.bank!, [f]: e.target.value } })} /></Field>
        )) : (
          <>
            <Field label={m.type === 'crypto' ? 'Coin and network' : 'Name on the account'}><input className="field" value={m.label} onChange={(e) => set(m.id, { label: e.target.value })} placeholder={m.type === 'crypto' ? 'USDT on TRC20' : ''} /></Field>
            <Field label={PAY_TYPES[m.type].field} hint={PAY_TYPES[m.type].hint}><input className="field" dir="ltr" autoComplete="off" spellCheck={false} value={m.value} onChange={(e) => set(m.id, { value: e.target.value })} /></Field>
          </>
        )}
        <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={m.enabled} onChange={(e) => set(m.id, { enabled: e.target.checked })} />Show to clients</label>
      </div>
    );
  };
  const part = (title: string, sub: string, mine: PayMethod[], more: [string, () => void][]) => (
    <section className="space-y-3">
      <div><h3 className="text-sm font-semibold text-brand-400">{title}</h3><p className="mt-0.5 text-xs text-white/60">{sub}</p></div>
      {mine.map(box)}
      <div className="flex flex-wrap gap-2">{more.map(([n, f]) => <button key={n} type="button" className="btn-ghost btn-sm" onClick={f}>{n}</button>)}</div>
    </section>
  );
  return (
    <div className="space-y-7 p-5">
      {part('From outside Egypt', 'International bank accounts and crypto', list.filter(isAbroad), [['Euro account', () => add('bank', 'EUR')], ['US dollar account', () => add('bank', 'USD')], ['British pound account', () => add('bank', 'GBP')], ['Crypto wallet', () => add('crypto')]])}
      {part('In Egypt', 'InstaPay, wallets and Egyptian banks', list.filter((m) => !isAbroad(m)), [['InstaPay', () => add('instapay')], ['Vodafone Cash', () => add('vodafone_cash')], ['Telda', () => add('telda')], ['Egyptian bank', () => add('bank', 'EGP')], ['Other', () => add('other')]])}
      <ActionButton className="btn-primary w-full" run={() => savePayMethodsAction(list)}>Save payment methods</ActionButton>
    </div>
  );
}
export function PayForm({ token, methods }: { token: string; methods: PayMethod[] }) {
  const [id, setId] = useState(methods[0]?.id);
  const m = methods.find((x) => x.id === id);
  return (
    <ActionForm action={(fd) => submitPaymentAction(token, fd)} className="space-y-5">
      <fieldset>
        <legend className="mb-2 text-sm text-white/60">How do you want to pay?</legend>
        <div className="space-y-2">{methods.map((x) => <label key={x.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-line px-4 py-3 text-sm has-[:checked]:border-blue-500"><input type="radio" name="method" value={x.id} checked={id === x.id} onChange={() => setId(x.id)} />{payName(x)}{x.type === 'crypto' && x.label ? ` (${x.label})` : ''}</label>)}</div>
      </fieldset>
      {m && (
        <div className="space-y-2 rounded-lg bg-tint p-4">
          {m.bank && <dl className="space-y-3">{bankLines(m.bank).map(([k, v]) => <div key={k} className="flex items-end justify-between gap-3"><div className="min-w-0"><dt className="text-xs text-white/60">{k}</dt><dd className="break-all text-sm" dir="auto">{v}</dd></div><CopyButton text={v} /></div>)}</dl>}
          {!m.bank && m.label && m.type !== 'crypto' && <div className="text-sm text-white/60">{m.label}</div>}
          {!m.bank && <div className="break-all font-mono text-sm" dir="ltr">{m.value}</div>}
          {!m.bank && <div className="flex gap-2"><CopyButton text={m.value} />{/^https:\/\//.test(m.value) && <a href={m.value} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">Open</a>}</div>}
          {m.type === 'crypto' && <p className="text-xs text-amber-300">Send only {m.label || 'the coin and network agreed with Seif'}. Anything sent on another network is lost.</p>}
        </div>
      )}
      <Field label="After you pay: transaction number, or the name you paid from"><input name="ref" className="field" required maxLength={120} dir="auto" /></Field>
      <button className="btn-primary w-full">I have paid</button>
    </ActionForm>
  );
}
