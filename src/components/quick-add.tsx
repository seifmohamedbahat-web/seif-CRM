'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ActionForm } from './action';
import { Field } from './ui';
import { Modal } from './modal';
import { createLead, logPaymentAction } from '@/actions/crm';
import { ExpenseFields } from './expense-ui';
import { DealFields } from './deal-ui';
import { AmountFields, cairoDay, KindField, MethodField, SourceField } from './money-ui';
import { addClientAction, addExpenseAction, addFollowupAction, addFormData, createPaymentRequestAction, newMeetingAction, saveDealAction } from '@/actions/work';
import type { R } from '@/actions/safe';
import { isWebsite, type SiteKind } from '@/lib/payments';

export type AddKind = 'lead' | 'client' | 'meeting' | 'followup' | 'payment' | 'request' | 'expense' | 'deal';
const LABEL: Record<AddKind, string> = { lead: 'Lead', client: 'Client', meeting: 'Meeting', followup: 'Follow-up', payment: 'Payment received', request: 'Payment link', expense: 'Expense', deal: 'Deal' };
const TITLE: Record<AddKind, string> = { lead: 'Add a lead', client: 'Add a client', meeting: 'Add a meeting', followup: 'Add a follow-up', payment: 'Record a payment', request: 'Create a payment link', expense: 'Add an expense', deal: 'Add a deal' };
const ACTION: Record<AddKind, (fd: FormData) => Promise<R<unknown>>> = { lead: createLead, client: addClientAction, meeting: newMeetingAction, followup: addFollowupAction, payment: logPaymentAction, request: createPaymentRequestAction, expense: addExpenseAction, deal: saveDealAction };
type Data = { companies: { id: string; name: string; site?: SiteKind | null }[]; google: boolean };

/** One "Add" button for everything. With a single kind it opens that form directly. */
export function QuickAdd({ kinds, label, companyId, className = 'btn-primary btn-sm' }: { kinds: AddKind[]; label?: string; companyId?: string; className?: string }) {
  const [menu, setMenu] = useState(false);
  const [kind, setKind] = useState<AddKind | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [menu]);
  const open = (k: AddKind) => { setMenu(false); setKind(k); addFormData().then(setData).catch(() => setData({ companies: [], google: false })); };
  return (
    <div className="relative" ref={box}>
      <button type="button" className={className} aria-expanded={kinds.length > 1 ? menu : undefined} onClick={() => (kinds.length === 1 ? open(kinds[0]) : setMenu((m) => !m))}>{label ?? 'Add'}</button>
      {menu && (
        <div className="absolute right-0 top-full z-40 mt-2 w-48 rounded-lg border border-line bg-raised p-1 shadow-xl">
          {kinds.map((k) => <button key={k} type="button" onClick={() => open(k)} className="block w-full rounded-md px-3 py-2 text-left text-sm text-white/80 hover:bg-tint2 hover:text-white">{LABEL[k]}</button>)}
        </div>
      )}
      {kind && (
        <Modal title={TITLE[kind]} onClose={() => setKind(null)}>
          <ActionForm action={ACTION[kind]} onDone={(r) => r.ok && setKind(null)} className="grid gap-4 sm:grid-cols-2">
            <Fields kind={kind} data={data} companyId={companyId} />
            <button className="btn-primary sm:col-span-2">Save</button>
          </ActionForm>
        </Modal>
      )}
    </div>
  );
}

function Who({ data, companyId, required, onChange }: { data: Data | null; companyId?: string; required?: boolean; onChange?: (id: string) => void }) {
  if (companyId) return <input type="hidden" name="company_id" value={companyId} />;
  return (
    <div className="sm:col-span-2"><Field label="Lead or client"><select name="company_id" className="field" required={required} defaultValue="" disabled={!data} onChange={(e) => onChange?.(e.target.value)}><option value="">{data ? (required ? 'Choose…' : 'Nobody in particular') : 'Loading…'}</option>{data?.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field></div>
  );
}
/** Tomorrow at noon, Cairo time, in the format datetime-local wants. */
const tomorrow = () => new Date(Date.now() + 864e5).toLocaleDateString('sv-SE', { timeZone: 'Africa/Cairo' }) + 'T12:00';

/** Money for a website belongs to a client. Money from the other sources often does not. */
function PaymentFields({ data, companyId }: { data: Data | null; companyId?: string }) {
  const [picked, setSource] = useState<string | null>(null), [who, setWho] = useState(companyId ?? '');
  // Until you choose, the kind of website is the one of this client's deal.
  const source = picked ?? `website_${data?.companies.find((c) => c.id === who)?.site ?? 'custom'}`, site = isWebsite(source);
  return (
    <>
      <div className="sm:col-span-2"><SourceField key={picked ?? source} value={source} onChange={setSource} /></div>
      <Who data={data} companyId={companyId} required={site} onChange={setWho} />
      <AmountFields />
      {site ? <KindField /> : <input type="hidden" name="kind" value="other" />}
      <MethodField /><Field label="Date"><input name="date" type="date" className="field" defaultValue={cairoDay()} max={cairoDay()} /></Field>
      <div className="sm:col-span-2"><Field label="Note"><input name="note" className="field" dir="auto" /></Field></div>
    </>
  );
}

function Fields({ kind, data, companyId }: { kind: AddKind; data: Data | null; companyId?: string }) {
  const [meet, setMeet] = useState(false);
  useEffect(() => { if (data?.google) setMeet(true); }, [data?.google]);
  switch (kind) {
    case 'lead':
    case 'client':
      return (
        <>
          <div className="sm:col-span-2"><Field label={kind === 'client' ? 'Client or business name' : 'Business name'}><input name="name" required className="field" autoFocus /></Field></div>
          <Field label="Contact person"><input name="contact" className="field" /></Field>
          <Field label="Phone / WhatsApp"><input name="phone" className="field" dir="ltr" inputMode="tel" /></Field>
          <Field label="Email"><input name="email" type="email" className="field" dir="ltr" /></Field>
          <Field label="Instagram"><input name="instagram" className="field" placeholder="@handle" dir="ltr" /></Field>
          <Field label="Industry"><input name="industry" className="field" /></Field>
          <Field label="City"><input name="city" className="field" /></Field>
          {kind === 'client' && <div className="sm:col-span-2"><Field label="Notes"><textarea name="notes" className="field min-h-[70px]" dir="auto" /></Field></div>}
        </>
      );
    case 'meeting':
      return (
        <>
          <Who data={data} companyId={companyId} />
          <div className="sm:col-span-2"><Field label="Title"><input name="title" className="field" defaultValue="Demo review" required /></Field></div>
          <Field label="When (Cairo time)"><input type="datetime-local" name="starts_at" className="field" required defaultValue={tomorrow()} /></Field>
          <Field label="Length"><select name="minutes" className="field" defaultValue="30"><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="45">45 minutes</option><option value="60">1 hour</option></select></Field>
          <div className="sm:col-span-2"><Field label="Guest email" hint="Leave empty to use the email saved on the lead"><input name="guest" type="email" className="field" dir="ltr" /></Field></div>
          <label className="flex items-start gap-2.5 text-sm sm:col-span-2"><input type="checkbox" name="meet" className="mt-1" checked={meet} disabled={!data?.google} onChange={(e) => setMeet(e.target.checked)} /><span>Add to Google Calendar with a Google Meet link{data && !data.google && <span className="block text-xs text-white/50">Google is not connected yet. <Link href="/settings/connectors" className="text-brand-400 underline">Connect it</Link></span>}</span></label>
          {meet ? <label className="flex items-center gap-2.5 text-sm sm:col-span-2"><input type="checkbox" name="invite" />Email the invitation to the guest</label>
            : <div className="sm:col-span-2"><Field label="Meeting link"><input name="link" className="field" dir="ltr" placeholder="https://" /></Field></div>}
        </>
      );
    case 'followup':
      return (
        <>
          <Who data={data} companyId={companyId} />
          <div className="sm:col-span-2"><Field label="What to do"><input name="title" className="field" required dir="auto" placeholder="Ask if they saw the demo" autoFocus /></Field></div>
          <Field label="When (Cairo time)"><input type="datetime-local" name="due_at" className="field" required defaultValue={tomorrow()} /></Field>
          <Field label="How"><select name="channel" className="field"><option value="call">Call</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option><option value="instagram">Instagram</option><option value="linkedin">LinkedIn</option><option value="meeting">Meeting</option><option value="other">Other</option></select></Field>
          <div className="sm:col-span-2"><Field label="Note"><input name="note" className="field" dir="auto" /></Field></div>
        </>
      );
    case 'payment': return <PaymentFields data={data} companyId={companyId} />;
    case 'request':
      return (
        <>
          <Who data={data} companyId={companyId} />
          <div className="sm:col-span-2"><Field label="What is it for" hint="Your client sees this"><input name="title" className="field" required dir="auto" placeholder="Website deposit" /></Field></div>
          <AmountFields /><SourceField /><KindField />
        </>
      );
    case 'expense': return <ExpenseFields />;
    case 'deal': return <><Who data={data} companyId={companyId} required /><DealFields /></>;
  }
}
