'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ActionForm } from './action';
import { Field } from './ui';
import { Modal } from './modal';
import { createLead, logPaymentAction } from '@/actions/crm';
import { addClientAction, addExpenseAction, addFollowupAction, addFormData, addProjectAction, createPaymentRequestAction, newMeetingAction } from '@/actions/work';
import type { R } from '@/actions/safe';

export type AddKind = 'lead' | 'client' | 'meeting' | 'followup' | 'payment' | 'request' | 'expense' | 'project';
const LABEL: Record<AddKind, string> = { lead: 'Lead', client: 'Client', meeting: 'Meeting', followup: 'Follow-up', payment: 'Payment received', request: 'Payment link', expense: 'Expense', project: 'Project' };
const TITLE: Record<AddKind, string> = { lead: 'Add a lead', client: 'Add a client', meeting: 'Add a meeting', followup: 'Add a follow-up', payment: 'Record a payment', request: 'Create a payment link', expense: 'Add an expense', project: 'Add a project' };
const ACTION: Record<AddKind, (fd: FormData) => Promise<R<unknown>>> = { lead: createLead, client: addClientAction, meeting: newMeetingAction, followup: addFollowupAction, payment: logPaymentAction, request: createPaymentRequestAction, expense: addExpenseAction, project: addProjectAction };
type Data = { companies: { id: string; name: string }[]; google: boolean };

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
        <div className="absolute right-0 top-full z-40 mt-2 w-48 rounded-lg border border-white/10 bg-[#0d0d0e] p-1 shadow-xl">
          {kinds.map((k) => <button key={k} type="button" onClick={() => open(k)} className="block w-full rounded-md px-3 py-2 text-left text-sm text-white/80 hover:bg-white/[0.07] hover:text-white">{LABEL[k]}</button>)}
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

function Who({ data, companyId, required }: { data: Data | null; companyId?: string; required?: boolean }) {
  if (companyId) return <input type="hidden" name="company_id" value={companyId} />;
  return (
    <div className="sm:col-span-2"><Field label="Lead or client"><select name="company_id" className="field" required={required} defaultValue="" disabled={!data}><option value="">{data ? (required ? 'Choose…' : 'Nobody in particular') : 'Loading…'}</option>{data?.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field></div>
  );
}
const Money = () => <div className="grid grid-cols-[1fr_100px] gap-2 sm:col-span-2"><Field label="Amount"><input className="field" type="number" min="0.01" step="any" name="amount" required /></Field><Field label="Currency"><select className="field" name="currency"><option>EGP</option><option>USD</option><option>EUR</option><option>SAR</option><option>AED</option><option>USDT</option></select></Field></div>;
const Kind = () => <Field label="Type"><select name="kind" className="field"><option value="deposit">Deposit</option><option value="balance">Final payment</option><option value="other">Other</option></select></Field>;
/** Tomorrow at noon, Cairo time, in the format datetime-local wants. */
const tomorrow = () => new Date(Date.now() + 864e5).toLocaleDateString('sv-SE', { timeZone: 'Africa/Cairo' }) + 'T12:00';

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
          <label className="flex items-start gap-2.5 text-sm sm:col-span-2"><input type="checkbox" name="meet" className="mt-1" checked={meet} disabled={!data?.google} onChange={(e) => setMeet(e.target.checked)} /><span>Add to Google Calendar with a Google Meet link{data && !data.google && <span className="block text-xs text-white/50">Google is not connected yet. <Link href="/settings/connections" className="text-blue-300 underline">Connect it</Link></span>}</span></label>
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
    case 'payment':
      return (
        <>
          <Who data={data} companyId={companyId} />
          <Money /><Kind />
          <Field label="Paid with"><select name="method" className="field"><option value="">Not set</option><option>InstaPay</option><option>Vodafone Cash</option><option>Telda</option><option>Crypto wallet</option><option>Bank transfer</option><option>Cash</option></select></Field>
          <div className="sm:col-span-2"><Field label="Note"><input name="note" className="field" dir="auto" /></Field></div>
        </>
      );
    case 'request':
      return (
        <>
          <Who data={data} companyId={companyId} />
          <div className="sm:col-span-2"><Field label="What is it for" hint="Your client sees this"><input name="title" className="field" required dir="auto" placeholder="Website deposit" /></Field></div>
          <Money /><Kind />
        </>
      );
    case 'expense':
      return (
        <>
          <div className="sm:col-span-2"><Field label="What was it for"><input name="title" className="field" required dir="auto" autoFocus /></Field></div>
          <Money />
          <Field label="Category"><select name="category" className="field"><option value="tools">Tools and subscriptions</option><option value="domains">Domains and hosting</option><option value="ads">Ads</option><option value="people">People</option><option value="other">Other</option></select></Field>
          <Field label="Note"><input name="note" className="field" dir="auto" /></Field>
        </>
      );
    case 'project':
      return (
        <>
          <Who data={data} companyId={companyId} />
          <div className="sm:col-span-2"><Field label="Project name"><input name="name" className="field" required autoFocus /></Field></div>
          <Field label="GitHub link"><input name="repo_url" className="field" dir="ltr" placeholder="https://github.com/…" /></Field>
          <Field label="Live site"><input name="live_url" className="field" dir="ltr" placeholder="https://" /></Field>
        </>
      );
  }
}
