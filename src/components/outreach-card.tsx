'use client';
import { useState } from 'react';
import { Check, Copy, ExternalLink, Pencil, RotateCcw, Send, X } from 'lucide-react';
import { ActionButton } from './action';
import { Tag } from './ui';
import { useToast } from './toast';
import { SiteLinks } from './site-links';
import { askSeifo } from './seifo-thread';
import type { SiteAndDeal } from '@/lib/deals';
import { approveMessageAction, editMessageAction, markSentAction, rejectMessageAction, sendReplyAction } from '@/actions/crm';

export type QMsg = { id: string; company_id: string; name: string; channel: string; step: number; subject: string | null; body: string; status: string; scheduled_at: string | null; instagram: string | null; linkedin: string | null; phone: string | null; to_email: string | null; error: string | null; created_by: string | null } & SiteAndDeal;

export function OutreachCard({ m, canEdit, price }: { m: QMsg; canEdit: boolean; price: boolean }) {
  const [edit, setEdit] = useState(false);
  const [subject, setSubject] = useState(m.subject ?? '');
  const [body, setBody] = useState(m.body);
  const toast = useToast();
  const manual = m.channel !== 'email';
  const isReply = m.step === 9;
  const profile = m.channel === 'linkedin' ? m.linkedin : m.instagram ? `https://instagram.com/${m.instagram}` : m.phone ? `https://wa.me/${m.phone.replace(/[^\d]/g, '')}?text=${encodeURIComponent(m.body)}` : null;
  return (
    <li className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <a href={`/leads/${m.company_id}`} className="text-sm font-semibold hover:text-brand-400">{m.name}</a>
        <Tag tone="blue">{m.channel}{isReply ? ' · reply' : ` · step ${m.step + 1}`}</Tag>
        {m.status === 'approved' && <Tag tone="green">approved{m.scheduled_at && new Date(m.scheduled_at) > new Date() ? ` · due ${new Date(m.scheduled_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}</Tag>}
        {m.status === 'failed' && <Tag tone="red">failed</Tag>}
        {m.to_email && <span className="font-mono text-xs text-white/60" dir="ltr">{m.to_email}</span>}
      </div>
      <SiteLinks s={m} price={price} />
      {m.error && <p className="text-xs text-red-300">{m.error}</p>}
      {edit ? (
        <div className="space-y-2">
          {!manual && <input dir="auto" className="field" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" />}
          <textarea dir="auto" className="field min-h-[150px] leading-relaxed" value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex gap-2"><ActionButton className="btn-primary btn-sm" run={() => editMessageAction(m.id, manual ? null : subject, body)} onDone={(r) => r.ok && setEdit(false)}><Check className="h-3.5 w-3.5" />Save</ActionButton><button className="btn-ghost btn-sm" onClick={() => setEdit(false)}>Cancel</button></div>
        </div>
      ) : (
        <div className="rounded-xl border border-line bg-black/30 p-4">
          {m.subject && <div dir="auto" className="mb-2 text-sm font-semibold">{m.subject}</div>}
          <p dir="auto" className="whitespace-pre-wrap text-sm leading-relaxed text-white/75">{m.body}</p>
        </div>
      )}
      {canEdit && !edit && (
        <div className="flex flex-wrap gap-2">
          {m.status === 'draft' && <ActionButton className="btn-primary btn-sm" run={() => approveMessageAction(m.id)}><Check className="h-3.5 w-3.5" />Approve</ActionButton>}
          {m.status === 'failed' && !isReply && <ActionButton className="btn-primary btn-sm" run={() => approveMessageAction(m.id)}><RotateCcw className="h-3.5 w-3.5" />Try again</ActionButton>}
          {isReply && m.to_email && <ActionButton className="btn-primary btn-sm" confirm="Send this reply to the lead now?" run={() => sendReplyAction(m.id)}><Send className="h-3.5 w-3.5" />Send now</ActionButton>}
          {manual && <>
            <button className="btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(m.body); toast('Message copied'); }}><Copy className="h-3.5 w-3.5" />Copy</button>
            {profile && <a className="btn-ghost btn-sm" target="_blank" rel="noreferrer" href={profile}><ExternalLink className="h-3.5 w-3.5" />{m.channel === 'linkedin' ? 'Open LinkedIn' : m.instagram ? 'Open Instagram' : 'Open WhatsApp'}</a>}
            {m.channel === 'instagram' && <button className="btn-primary btn-sm" onClick={() => { toast('Seifo is on it. He shows the message and waits for your yes'); void askSeifo(`Send the Instagram message ${m.id} to ${m.name} from my account.`, false); }}><Send className="h-3.5 w-3.5" />Let Seifo send it</button>}
            <ActionButton className="btn-ghost btn-sm" run={() => markSentAction(m.id)}><Check className="h-3.5 w-3.5" />I sent it</ActionButton>
          </>}
          <button className="btn-ghost btn-sm" onClick={() => setEdit(true)}><Pencil className="h-3.5 w-3.5" />Edit</button>
          <ActionButton className="btn-danger btn-sm" run={() => rejectMessageAction(m.id)}><X className="h-3.5 w-3.5" />Reject</ActionButton>
        </div>
      )}
    </li>
  );
}
