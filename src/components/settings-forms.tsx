'use client';
import { useState } from 'react';
import { Copy, UserPlus } from 'lucide-react';
import { ActionButton, ActionForm } from './action';
import { Field } from './ui';
import { useToast } from './toast';
import { changePasswordAction, changeRoleAction, inviteAction, saveSettingsAction, setUserStatusAction, declineUserAction } from '@/actions/admin';
import { ROLES, ROLE_LABEL, type Role } from '@/lib/rbac';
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
  const [site, setSite] = useState(s.site);
  const [clients, setClients] = useState(s.clients);
  const [voice, setVoice] = useState(s.voice);
  const b = (k: keyof Settings['brand'], label: string, full = false) => <div className={full ? 'sm:col-span-2' : ''}><Field label={label}><input className="field" dir="auto" value={brand[k]} onChange={(e) => setBrand({ ...brand, [k]: e.target.value })} /></Field></div>;
  return (
    <div className="divide-y divide-white/[0.07]">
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
      <Section title="My site" sub="Repo the Builder agent edits (owner only). Uses GITHUB_TOKEN_HQ." onSave={() => saveSettingsAction('site', site)}>
        <Field label="Repo (owner/name)"><input className="field" dir="ltr" placeholder="seif/portfolio" value={site.repo} onChange={(e) => setSite({ ...site, repo: e.target.value.trim() })} /></Field>
        <Field label="Base branch"><input className="field" dir="ltr" value={site.branch} onChange={(e) => setSite({ ...site, branch: e.target.value })} /></Field>
      </Section>
      <Section title="Clients" sub="Where client projects are created. Uses GITHUB_TOKEN_CLIENTS." onSave={() => saveSettingsAction('clients', clients)}>
        <Field label="Clients GitHub org"><input className="field" dir="ltr" placeholder="seif-clients" value={clients.org} onChange={(e) => setClients({ ...clients, org: e.target.value.trim() })} /></Field>
        <Field label="Template repo (owner/name)"><input className="field" dir="ltr" placeholder="seif-clients/site-template" value={clients.templateRepo} onChange={(e) => setClients({ ...clients, templateRepo: e.target.value.trim() })} /></Field>
      </Section>
      <Section title="Voice" sub="Seifo can ring you inside the CRM and read your news out loud, for free." onSave={() => saveSettingsAction('voice', voice)}>
        <Field label="Voice language"><select className="field" value={voice.lang} onChange={(e) => setVoice({ ...voice, lang: e.target.value as 'ar-EG' | 'en-US' })}><option value="ar-EG">Egyptian Arabic</option><option value="en-US">English</option></select></Field>
        <Field label="Your phone (for calls)"><input className="field" dir="ltr" value={voice.phone} onChange={(e) => setVoice({ ...voice, phone: e.target.value })} /></Field>
        <label className="flex cursor-pointer items-center gap-3 text-sm sm:col-span-2"><input type="checkbox" className="h-4 w-4 accent-blue-600" checked={voice.dailyCall} onChange={(e) => setVoice({ ...voice, dailyCall: e.target.checked })} />Ring me in the CRM every day with my news <span className="text-xs text-muted">(free)</span></label>
        <Field label="Ring at (Cairo time)" hint="While the CRM is open. When it is online, a phone with notifications on gets the call at about 9 in the morning."><input type="time" className="field" value={voice.callAt} onChange={(e) => setVoice({ ...voice, callAt: e.target.value || '09:00' })} /></Field>
        <div className="flex items-end"><button type="button" className="btn-ghost btn-sm" onClick={() => window.dispatchEvent(new Event('seifo:call'))}>Call me now</button></div>
        <label className="flex cursor-pointer items-start gap-3 text-sm sm:col-span-2"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-blue-600" checked={voice.phoneCall} onChange={(e) => setVoice({ ...voice, phoneCall: e.target.checked })} /><span>Call my phone number through Bland<br /><span className="text-xs text-muted">Not free: Bland calls outside the US and Canada need at least $5 of credit, then it is paid per minute.</span></span></label>
      </Section>
    </div>
  );
}

export function InviteForm() {
  const [link, setLink] = useState('');
  const toast = useToast();
  return (
    <div className="space-y-3 p-5">
      <ActionForm action={inviteAction} className="space-y-3" onDone={(r) => r.ok && setLink((r.data as { link: string }).link)}>
        <Field label="Email"><input name="email" type="email" required className="field" dir="ltr" /></Field>
        <Field label="Role"><select name="role" className="field" defaultValue="sales">{ROLES.filter((r) => r !== 'owner').map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></Field>
        <button className="btn-primary w-full"><UserPlus className="h-4 w-4" />Create invite</button>
      </ActionForm>
      {link && <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3"><p className="mb-2 text-xs text-emerald-200">Send this link (valid 7 days):</p><code className="block break-all font-mono text-xs text-emerald-100" dir="ltr">{link}</code><button className="btn-ghost btn-sm mt-2" onClick={() => { navigator.clipboard?.writeText(link); toast('Link copied'); }}><Copy className="h-3.5 w-3.5" />Copy</button></div>}
    </div>
  );
}

export function RoleSelect({ id, role, self }: { id: string; role: Role; self: boolean }) {
  const toast = useToast();
  const [v, setV] = useState(role);
  return <select disabled={self} className="field !w-auto !py-1.5 text-xs" value={v} onChange={async (e) => { const n = e.target.value as Role; setV(n); const r = await changeRoleAction(id, n); toast(r.ok ? 'Role updated' : r.error, r.ok); }}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>;
}

export function UserToggle({ id, status, self }: { id: string; status: string; self: boolean }) {
  if (self || status === 'invited') return null;
  if (status === 'pending') return <><ActionButton className="btn-primary btn-sm" run={() => setUserStatusAction(id, 'active')}>Approve</ActionButton><ActionButton className="btn-danger btn-sm" confirm="Remove this request?" run={() => declineUserAction(id)}>Decline</ActionButton></>;
  return status === 'disabled' ? <ActionButton run={() => setUserStatusAction(id, 'active')}>Enable</ActionButton> : <ActionButton className="btn-danger btn-sm" confirm="Disable this user? They are logged out immediately." run={() => setUserStatusAction(id, 'disabled')}>Disable</ActionButton>;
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
