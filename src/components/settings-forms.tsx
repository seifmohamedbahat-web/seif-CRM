'use client';
import { useState } from 'react';
import { ActionButton, ActionForm } from './action';
import { Field } from './ui';
import { changePasswordAction, saveSettingsAction } from '@/actions/admin';
import type { Settings } from '@/lib/settings';

function Section({ title, sub, children, onSave }: { title: string; sub?: string; children: React.ReactNode; onSave: () => ReturnType<typeof saveSettingsAction> }) {
  return (
    <div className="space-y-4 p-5">
      <div><h3 className="text-sm font-semibold">{title}</h3>{sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}</div>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
      <ActionButton className="btn-primary btn-sm" run={onSave}>Save {title.toLowerCase()}</ActionButton>
    </div>
  );
}

export function SettingsForms({ s }: { s: Settings }) {
  const [brand, setBrand] = useState(s.brand);
  const [offer, setOffer] = useState(s.offer);
  const [out, setOut] = useState(s.outreach);
  const b = (k: keyof Settings['brand'], label: string, full = false) => <div className={full ? 'sm:col-span-2' : ''}><Field label={label}><input className="field" dir="auto" value={brand[k]} onChange={(e) => setBrand({ ...brand, [k]: e.target.value })} /></Field></div>;
  return (
    <div className="divide-y divide-line">
      <Section title="Brand" sub="Used in demos, emails, proposals and by Seifo." onSave={() => saveSettingsAction('brand', brand)}>
        {b('name', 'Your name')}{b('agent', 'Agent name')}{b('tagline', 'Tagline', true)}{b('services', 'Services (one line)', true)}{b('email', 'Work email')}{b('phone', 'Phone')}{b('whatsapp', 'WhatsApp number')}{b('instagram', 'Instagram handle')}{b('linktree', 'Linktree')}{b('website', 'Portfolio URL')}{b('bookingUrl', 'Cal.com booking link', true)}{b('city', 'City')}
      </Section>
      <Section title="Offer" sub="Referenced by the copywriter and proposals." onSave={() => saveSettingsAction('offer', offer)}>
        <div className="sm:col-span-2"><Field label="Demo note"><input className="field" dir="auto" value={offer.demoNote} onChange={(e) => setOffer({ ...offer, demoNote: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="What to say about price" hint="The agents never name a price. They say this, then ask from the questions below."><textarea className="field min-h-[70px]" dir="auto" value={offer.priceNote} onChange={(e) => setOffer({ ...offer, priceNote: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Questions before a price (one per line)"><textarea className="field min-h-[150px]" dir="auto" value={offer.questions} onChange={(e) => setOffer({ ...offer, questions: e.target.value })} /></Field></div>
        <Field label="Demo time"><input className="field" value={offer.demoTime} onChange={(e) => setOffer({ ...offer, demoTime: e.target.value })} /></Field>
        <Field label="Deposit"><input className="field" value={offer.deposit} onChange={(e) => setOffer({ ...offer, deposit: e.target.value })} /></Field>
        <Field label="Full website time"><input className="field" value={offer.delivery} onChange={(e) => setOffer({ ...offer, delivery: e.target.value })} /></Field>
      </Section>
      <Section title="Outreach" sub="Safety rails for cold email." onSave={() => saveSettingsAction('outreach', out)}>
        <Field label="Daily email cap" hint="Start at 10–15. They go out from your own Gmail, so many spam reports can limit your account."><input className="field" type="number" min={1} max={500} value={out.dailyEmailCap} onChange={(e) => setOut({ ...out, dailyEmailCap: Number(e.target.value) })} /></Field>
        <Field label="Sender name"><input className="field" value={out.senderName} onChange={(e) => setOut({ ...out, senderName: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Field label="Footer identity line" hint="Shown above the unsubscribe link in every email."><input className="field" dir="auto" value={out.footerAddress} onChange={(e) => setOut({ ...out, footerAddress: e.target.value })} /></Field></div>
        <Field label="Follow-up 1 after (days)"><input className="field" type="number" min={1} value={out.followupDays[0]} onChange={(e) => setOut({ ...out, followupDays: [Number(e.target.value), out.followupDays[1]] })} /></Field>
        <Field label="Follow-up 2 after (days)"><input className="field" type="number" min={2} value={out.followupDays[1]} onChange={(e) => setOut({ ...out, followupDays: [out.followupDays[0], Number(e.target.value)] })} /></Field>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-amber-500/20 bg-amber-500/[0.05] p-3.5 text-sm sm:col-span-2"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-blue-600" checked={out.autoApprove} onChange={(e) => setOut({ ...out, autoApprove: e.target.checked })} /><span><b>Auto-approve drafts</b><br /><span className="text-xs text-muted">Emails then send daily with no review. Keep OFF until your replies and spam-rate look healthy.</span></span></label>
      </Section>
    </div>
  );
}

export function PasswordForm() {
  return (
    <ActionForm action={changePasswordAction} className="space-y-3 p-5">
      <Field label="Current password"><input name="current" type="password" required className="field" autoComplete="current-password" /></Field>
      <Field label="New password (10+ chars)"><input name="next" type="password" required minLength={10} className="field" autoComplete="new-password" /></Field>
      <button className="btn-ghost">Change password</button>
    </ActionForm>
  );
}
