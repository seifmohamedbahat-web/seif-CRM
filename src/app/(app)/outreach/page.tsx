import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { getSettings } from '@/lib/settings';
import { emailProvider } from '@/lib/integrations/email';
import { sentToday } from '@/lib/agents/outreach';
import { ActionButton } from '@/components/action';
import { Card, CardHead, Empty, PageHeader, Tag, Stat } from '@/components/ui';
import { OutreachCard, type QMsg } from '@/components/outreach-card';
import { sendDueNowAction, syncGmailAction } from '@/actions/crm';
import { fmtDate } from '@/lib/util';
import { googleStatus } from '@/lib/integrations/google';
import { linksArePublic, withPublicLinks } from '@/lib/local';
import Link from 'next/link';

export const metadata = { title: 'Outreach' };
export const dynamic = 'force-dynamic';

export default async function Outreach() {
  const u = await pageAccess('messages', 'view');
  const canEdit = can(u.role, 'messages', 'edit');
  const s = await getSettings();
  const [queue, sent, replies, today, g] = await Promise.all([
    sql`select m.id, m.company_id, c.name, m.channel, m.step, m.subject, m.body, m.status, m.scheduled_at, c.instagram, c.linkedin, c.phone, ct.email to_email, m.error, m.created_by
      from messages m join companies c on c.id = m.company_id left join contacts ct on ct.id = m.contact_id
      where m.direction = 'out' and m.status in ('draft','approved','failed') order by (m.status = 'draft') desc, c.name, m.company_id, m.step limit 120`,
    sql`select m.id, c.id cid, c.name, m.channel, m.step, m.sent_at, m.opened, m.replied from messages m join companies c on c.id = m.company_id where m.direction = 'out' and m.status = 'sent' order by m.sent_at desc limit 10`,
    sql`select m.id, c.id cid, c.name, m.reply_class, left(m.body, 220) body, m.created_at from messages m join companies c on c.id = m.company_id where m.direction = 'in' order by m.created_at desc limit 8`,
    sentToday(),
    googleStatus().catch(() => ({ connected: false })),
  ]);
  const q = (queue as unknown as QMsg[]).map((m) => ({ ...m, body: withPublicLinks(m.body) }));
  const email = q.filter((m) => m.channel === 'email');
  const dms = q.filter((m) => m.channel !== 'email');
  const provider = emailProvider();
  const tone = (c?: string | null) => (c === 'interested' ? 'green' : c === 'unsubscribe' || c === 'not_interested' ? 'red' : c === 'question' ? 'blue' : 'amber') as 'green' | 'red' | 'blue' | 'amber';

  return (
    <>
      <PageHeader title="Outreach" sub="Cold emails go out only after you approve them, capped per day, with a one-click unsubscribe in every message. Instagram and WhatsApp messages are drafted for you to send by hand. Automated DMs get accounts banned."
        actions={canEdit && <><ActionButton className="btn-primary" run={sendDueNowAction} confirm="Send all approved, due emails now (within today's cap)?">Send due emails</ActionButton>{g.connected && <ActionButton className="btn-ghost" run={syncGmailAction}>Check Gmail replies</ActionButton>}</>} />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Sent today" value={`${today} / ${s.outreach.dailyEmailCap}`} hint="Daily cap. Change in Brand & site" />
        <Stat label="Need approval" value={q.filter((m) => m.status === 'draft').length} tone={q.some((m) => m.status === 'draft') ? 'warn' : 'default'} />
        <Stat label="Approved, waiting" value={q.filter((m) => m.status === 'approved').length} />
        <Stat label="Auto-approve" value={s.outreach.autoApprove ? 'ON' : 'OFF'} hint="Recommended OFF until replies look good" tone={s.outreach.autoApprove ? 'warn' : 'default'} />
      </div>
      {!linksArePublic() && <div className="mb-4 rounded-xl border border-amber-500/30 px-4 py-3 text-sm text-amber-100">Demo links point at this computer, so clients cannot open them, and emails are held until that changes. Put the CRM online (README, “Put it online”) with the same database, then set its address in <Link className="underline" href="/settings/connections">Connections</Link> → Public address.</div>}
      {!provider && <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">No email sender is configured, so approved emails will wait. Set <span className="font-mono text-xs">RESEND_API_KEY</span> (free 100/day) or <span className="font-mono text-xs">SMTP_*</span> and <span className="font-mono text-xs">OUTREACH_FROM</span> in <Link className="underline" href="/settings/connections">Connections</Link>. Use a separate lookalike domain. Never your main one.</div>}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHead title="Cold email" sub={`${email.length} in queue`} />
          {email.length === 0 ? <Empty title="No emails queued" sub="Draft outreach from a lead page, or let the daily pipeline do it." /> : <ul className="divide-y divide-white/[0.06]">{email.map((m) => <OutreachCard key={m.id} m={m} canEdit={canEdit} />)}</ul>}
        </Card>
        <Card>
          <CardHead title="Instagram, LinkedIn and WhatsApp" sub="Copy → open the profile → send by hand → mark sent" />
          {dms.length === 0 ? <Empty title="No DMs queued" sub="Leads without an email get a DM draft here." /> : <ul className="divide-y divide-white/[0.06]">{dms.map((m) => <OutreachCard key={m.id} m={m} canEdit={canEdit} />)}</ul>}
        </Card>
        <Card>
          <CardHead title="Replies" sub="Classified automatically" />
          {replies.length === 0 ? <Empty title="No replies yet" sub="Replies arrive via the webhook, Gmail sync, or when you log them on a lead." /> : (
            <ul className="divide-y divide-white/[0.06]">{replies.map((r) => (
              <li key={r.id} className="px-5 py-3.5"><div className="flex items-center gap-2"><Link href={`/leads/${r.cid}`} className="text-sm font-semibold hover:text-blue-300">{r.name}</Link><Tag tone={tone(r.reply_class)}>{(r.reply_class ?? 'reply').replace('_', ' ')}</Tag><span className="ml-auto font-mono text-xs text-white/60">{fmtDate(r.created_at)}</span></div><p dir="auto" className="mt-1 line-clamp-2 text-xs text-muted">{r.body}</p></li>
            ))}</ul>
          )}
        </Card>
        <Card>
          <CardHead title="Recently sent" />
          {sent.length === 0 ? <Empty title="Nothing sent yet" /> : <ul className="divide-y divide-white/[0.06]">{sent.map((m) => <li key={m.id} className="flex items-center gap-3 px-5 py-3 text-sm"><Link href={`/leads/${m.cid}`} className="font-semibold hover:text-blue-300">{m.name}</Link><Tag tone="blue">{m.channel} · step {m.step + 1}</Tag>{m.replied && <Tag tone="blue">replied</Tag>}<span className="ml-auto font-mono text-xs text-white/60">{fmtDate(m.sent_at)}</span></li>)}</ul>}
        </Card>
      </div>
    </>
  );
}
