'use client';
import { useState } from 'react';
import { ActionButton, ActionForm } from './action';
import { Field } from './ui';
import { useToast } from './toast';
import { STATUS_LABEL } from './ui';
import { buildDemoAction, draftOutreachAction, logReplyAction, saveLeadNotes, setLeadStatus} from '@/actions/crm';
import { updateCompanyAction } from '@/actions/work';
import { Modal } from './modal';
import { assignLeadAction } from '@/actions/admin';

export const ALL_STATUSES = ['new', 'researched', 'demo_ready', 'contacted', 'followup_1', 'followup_2', 'replied', 'meeting_booked', 'meeting_confirmed', 'deposit_paid', 'in_progress', 'delivered', 'paid_full', 'lost', 'unsubscribed'];

export function StatusSelect({ id, status, disabled }: { id: string; status: string; disabled?: boolean }) {
  const [v, setV] = useState(status);
  const toast = useToast();
  return (
    <select className="field !w-auto !py-2 text-xs" disabled={disabled} value={v} aria-label="Lead stage"
      onChange={async (e) => { setV(e.target.value); const r = await setLeadStatus(id, e.target.value); toast(r.ok ? 'Stage updated' : r.error, r.ok); }}>
      {ALL_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL(s)}</option>)}
    </select>
  );
}

export function QuickActions({ id, hasDemo, canEdit, canMsg }: { id: string; hasDemo: boolean; canEdit: boolean; canMsg: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      {canEdit && <ActionButton className="btn-primary btn-sm" run={() => buildDemoAction(id, hasDemo)}>{hasDemo ? 'Rebuild demo' : 'Build demo'}</ActionButton>}
      {canMsg && <ActionButton className="btn-ghost btn-sm" run={() => draftOutreachAction(id)}>Draft outreach</ActionButton>}
    </div>
  );
}

export function DemoLink({ url, previewUrl }: { url: string; previewUrl: string }) {
  const toast = useToast();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 flex-1 truncate rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-blue-200" dir="ltr">{url}</code>
      <button className="btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(url); toast('Demo link copied'); }}>Copy</button>
      <a className="btn-ghost btn-sm" href={previewUrl} target="_blank" rel="noreferrer">Open</a>
    </div>
  );
}

export function NotesForm({ id, notes, assignedTo, users, canAssign }: { id: string; notes: string; assignedTo: string | null; users: { id: string; name: string; email: string }[]; canAssign: boolean }) {
  const [n, setN] = useState(notes);
  const [a, setA] = useState(assignedTo ?? '');
  return (
    <div className="space-y-3">
      <Field label="Notes"><textarea className="field min-h-[90px]" dir="auto" value={n} onChange={(e) => setN(e.target.value)} /></Field>
      {canAssign && (
        <Field label="Assigned to (Client builder sees only these)"><select className="field" value={a} onChange={(e) => setA(e.target.value)}><option value="">Nobody</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name || u.email}</option>)}</select></Field>
      )}
      <ActionButton className="btn-ghost btn-sm" run={async () => { const r = await saveLeadNotes(id, n, a || null); if (r.ok && canAssign) await assignLeadAction(id, a || null); return r; }}>Save</ActionButton>
    </div>
  );
}

export function LogReply({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [ch, setCh] = useState<'email' | 'instagram' | 'whatsapp' | 'linkedin'>('email');
  if (!open) return <button className="btn-ghost btn-sm" onClick={() => setOpen(true)}>Log a reply</button>;
  return (
    <div className="w-full space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
      <p className="text-xs text-muted">Paste what they wrote (email, Instagram DM or WhatsApp). The agent classifies it, stops the sequence and drafts a reply if they&apos;re interested.</p>
      <select className="field !w-auto" value={ch} onChange={(e) => setCh(e.target.value as typeof ch)}><option value="email">Email</option><option value="instagram">Instagram DM</option><option value="whatsapp">WhatsApp</option><option value="linkedin">LinkedIn</option></select>
      <textarea dir="auto" className="field min-h-[90px]" value={text} onChange={(e) => setText(e.target.value)} placeholder="Their reply…" />
      <div className="flex gap-2">
        <ActionButton className="btn-primary btn-sm" run={() => logReplyAction(id, text, ch)} onDone={(r) => { if (r.ok) { setOpen(false); setText(''); } }}>Classify & save</ActionButton>
        <button className="btn-ghost btn-sm" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

export type Editable = { name: string; industry: string | null; city: string | null; country: string | null; phone: string | null; instagram: string | null; website: string | null; address: string | null; contact: string | null; email: string | null };
export function EditDetails({ id, c }: { id: string; c: Editable }) {
  const [open, setOpen] = useState(false);
  const f = (name: keyof Editable, label: string, type = 'text') => <Field label={label}><input name={name} type={type} defaultValue={c[name] ?? ''} className="field" dir={['phone', 'instagram', 'website', 'email'].includes(name) ? 'ltr' : 'auto'} required={name === 'name'} /></Field>;
  return (
    <>
      <button className="btn-ghost btn-sm" onClick={() => setOpen(true)}>Edit</button>
      {open && (
        <Modal title="Edit details" onClose={() => setOpen(false)}>
          <ActionForm action={(fd) => updateCompanyAction(id, fd)} resetOnSuccess={false} onDone={(r) => r.ok && setOpen(false)} className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">{f('name', 'Business name')}</div>
            {f('contact', 'Contact person')}{f('email', 'Email', 'email')}{f('phone', 'Phone / WhatsApp')}{f('instagram', 'Instagram')}
            {f('website', 'Website')}{f('industry', 'Industry')}{f('city', 'City')}{f('address', 'Address')}
            <button className="btn-primary sm:col-span-2">Save</button>
          </ActionForm>
        </Modal>
      )}
    </>
  );
}
