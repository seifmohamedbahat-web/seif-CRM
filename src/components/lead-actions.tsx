'use client';
import { useState } from 'react';
import { Copy, ExternalLink, MessageSquareReply, Sparkles, Wand2 } from 'lucide-react';
import { ActionButton, ActionForm } from './action';
import { Field } from './ui';
import { useToast } from './toast';
import { buildDemoAction, draftOutreachAction, logReplyAction, saveLeadNotes, setLeadStatus, logPaymentAction, addMeetingAction } from '@/actions/crm';
import { assignLeadAction } from '@/actions/admin';

export const ALL_STATUSES = ['new', 'researched', 'demo_ready', 'contacted', 'followup_1', 'followup_2', 'replied', 'meeting_booked', 'meeting_confirmed', 'deposit_paid', 'in_progress', 'delivered', 'paid_full', 'lost', 'unsubscribed'];

export function StatusSelect({ id, status, disabled }: { id: string; status: string; disabled?: boolean }) {
  const [v, setV] = useState(status);
  const toast = useToast();
  return (
    <select className="field !w-auto !py-2 text-xs font-semibold capitalize" disabled={disabled} value={v} aria-label="Lead stage"
      onChange={async (e) => { setV(e.target.value); const r = await setLeadStatus(id, e.target.value); toast(r.ok ? 'Stage updated' : r.error, r.ok); }}>
      {ALL_STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
    </select>
  );
}

export function QuickActions({ id, hasDemo, canEdit, canMsg }: { id: string; hasDemo: boolean; canEdit: boolean; canMsg: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      {canEdit && <ActionButton className="btn-primary btn-sm" run={() => buildDemoAction(id, hasDemo)}><Wand2 className="h-3.5 w-3.5" />{hasDemo ? 'Rebuild demo' : 'Build demo'}</ActionButton>}
      {canMsg && <ActionButton className="btn-ghost btn-sm" run={() => draftOutreachAction(id)}><Sparkles className="h-3.5 w-3.5" />Draft outreach</ActionButton>}
    </div>
  );
}

export function DemoLink({ url, previewUrl }: { url: string; previewUrl: string }) {
  const toast = useToast();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 flex-1 truncate rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-[11px] text-blue-200" dir="ltr">{url}</code>
      <button className="btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(url); toast('Demo link copied'); }}><Copy className="h-3.5 w-3.5" />Copy</button>
      <a className="btn-ghost btn-sm" href={previewUrl} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" />Open</a>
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
  const [ch, setCh] = useState<'email' | 'instagram' | 'whatsapp'>('email');
  if (!open) return <button className="btn-ghost btn-sm" onClick={() => setOpen(true)}><MessageSquareReply className="h-3.5 w-3.5" />Log a reply</button>;
  return (
    <div className="w-full space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
      <p className="text-xs text-muted">Paste what they wrote (email, Instagram DM or WhatsApp). The agent classifies it, stops the sequence and drafts a reply if they&apos;re interested.</p>
      <select className="field !w-auto" value={ch} onChange={(e) => setCh(e.target.value as typeof ch)}><option value="email">Email</option><option value="instagram">Instagram DM</option><option value="whatsapp">WhatsApp</option></select>
      <textarea dir="auto" className="field min-h-[90px]" value={text} onChange={(e) => setText(e.target.value)} placeholder="Their reply…" />
      <div className="flex gap-2">
        <ActionButton className="btn-primary btn-sm" run={() => logReplyAction(id, text, ch)} onDone={(r) => { if (r.ok) { setOpen(false); setText(''); } }}>Classify & save</ActionButton>
        <button className="btn-ghost btn-sm" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

export function MiniForms({ id, canMoney, canMeet }: { id: string; canMoney: boolean; canMeet: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {canMeet && (
        <ActionForm action={addMeetingAction} className="space-y-3 rounded-xl border border-white/[0.07] p-4">
          <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/45">Add meeting</div>
          <input type="hidden" name="company_id" value={id} />
          <input className="field" type="datetime-local" name="starts_at" required />
          <input className="field" name="link" placeholder="Meeting link (Meet / Zoom)" dir="ltr" />
          <button className="btn-ghost btn-sm">Add</button>
        </ActionForm>
      )}
      {canMoney && (
        <ActionForm action={logPaymentAction} className="space-y-3 rounded-xl border border-white/[0.07] p-4">
          <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/45">Log payment</div>
          <input type="hidden" name="company_id" value={id} />
          <div className="grid grid-cols-[1fr_88px] gap-2"><input className="field" type="number" min="1" step="any" name="amount" placeholder="Amount" required /><select className="field" name="currency"><option>EGP</option><option>USD</option><option>SAR</option><option>AED</option><option>EUR</option></select></div>
          <select className="field" name="kind"><option value="deposit">Deposit</option><option value="balance">Final balance</option><option value="other">Other</option></select>
          <button className="btn-ghost btn-sm">Log</button>
        </ActionForm>
      )}
    </div>
  );
}
