import { sql } from '../db';
import { logActivity, SYSTEM, type Actor } from '../activity';
import { getSettings } from '../settings';
import { env } from '../env';
import { linksArePublic, publicUrl, withPublicLinks } from '../local';
import { sign, safeEqual } from '../crypto';
import { sendMail, emailProvider } from '../integrations/email';
import { ensureDemo } from './demo';
import { draftMessage, draftReply } from './copy';
import { classifyReply, type ReplyClass } from './classify';
import { errMsg } from '../util';
import { notify } from '../notify';
import { studyLead } from './study';

export const unsubscribeToken = (companyId: string) => `${companyId}.${sign('unsub:' + companyId)}`;
export function parseUnsubscribeToken(t: string): string | null {
  const [id, sig] = t.split('.');
  return id && sig && safeEqual(sig, sign('unsub:' + id)) ? id : null;
}
const NOT_PUBLIC = 'Nothing was sent: the demo and unsubscribe links point at your own computer, so nobody else can open them. Put the CRM online and set its address in Connections → Public address.';
export const demoUrl = (slug: string) => `${publicUrl()}/demo/${slug}`;

const STEP_STATUS = ['contacted', 'followup_1', 'followup_2'] as const;
const STOP = ['replied', 'meeting_booked', 'meeting_confirmed', 'deposit_paid', 'in_progress', 'delivered', 'paid_full', 'lost', 'unsubscribed'];

/** Draft the whole sequence for a lead (email: day 0/3/7; DM: step 0 + follow-up). Never sends. */
export async function createDrafts(companyId: string, actor: Actor): Promise<{ created: number; channel: string }> {
  const s = await getSettings();
  const [c] = await sql`select * from companies where id = ${companyId}`;
  if (!c) throw new Error('Lead not found');
  if (c.unsubscribed) throw new Error('Lead unsubscribed — not drafting');
  const [pending] = await sql`select count(*)::int n from messages where company_id = ${companyId} and direction = 'out' and status in ('draft','approved')`;
  if (pending.n > 0) return { created: 0, channel: c.channel_pref };

  const contacts = await sql`select * from contacts where company_id = ${companyId} order by is_primary desc, created_at asc`;
  const withEmail = contacts.find((x) => x.email);
  const suppressed = withEmail ? (await sql`select 1 from suppression where email = lower(${withEmail.email})`).length > 0 : false;
  let channel: 'email' | 'instagram' | 'whatsapp' | 'linkedin' | null = null;
  if (withEmail && !suppressed) channel = 'email';
  else if (c.source === 'linkedin' && c.linkedin) channel = 'linkedin';
  else if (c.instagram) channel = 'instagram';
  else if (c.whatsapp || c.phone) channel = 'whatsapp';
  if (!channel) throw new Error('No contact channel (no email, Instagram or phone)');

  const study = await studyLead(companyId);
  const demo = await ensureDemo(companyId, actor);
  const url = demoUrl(demo.slug);
  const contact = withEmail ?? contacts[0] ?? null;
  const steps: (0 | 1 | 2)[] = channel === 'email' ? [0, 1, 2] : [0, 1];
  const delays = [0, s.outreach.followupDays[0], s.outreach.followupDays[1]];
  let created = 0;
  for (const step of steps) {
    const d = await draftMessage({
      name: c.name, contactName: contact?.name, industry: c.industry, city: c.city, rating: c.rating ? Number(c.rating) : null, reviews: c.reviews_count,
      source: c.source, language: c.language, channel, step, demoUrl: url, study,
    });
    await sql`insert into messages (company_id, contact_id, channel, step, subject, body, status, scheduled_at, created_by)
      values (${companyId}, ${contact?.id ?? null}, ${channel}, ${step}, ${d.subject}, ${d.body}, 'draft', ${new Date(Date.now() + delays[step] * 86400000)}, ${actor.name})`;
    created++;
  }
  await sql`update companies set channel_pref = ${channel}, updated_at = now() where id = ${companyId}`;
  await logActivity(actor, `drafted ${created} ${channel} messages`, 'company', companyId);
  if (s.outreach.autoApprove) await approveForCompany(companyId, actor);
  return { created, channel };
}

export async function approveMessage(id: string, actor: Actor) {
  await sql`update messages set status = 'approved', scheduled_at = coalesce(scheduled_at, now()) where id = ${id} and status = 'draft'`;
  await logActivity(actor, 'approved message', 'message', id);
}
export async function approveForCompany(companyId: string, actor: Actor) {
  await sql`update messages set status = 'approved' where company_id = ${companyId} and direction = 'out' and status = 'draft'`;
  await logActivity(actor, 'approved sequence', 'company', companyId);
}
export async function rejectMessage(id: string, actor: Actor) {
  await sql`update messages set status = 'skipped' where id = ${id} and status in ('draft','approved')`;
  await logActivity(actor, 'rejected message', 'message', id);
}
export async function editMessage(id: string, subject: string | null, body: string, actor: Actor) {
  await sql`update messages set subject = ${subject}, body = ${body} where id = ${id} and status in ('draft','approved')`;
  await logActivity(actor, 'edited message', 'message', id);
}

async function afterSend(companyId: string, step: number) {
  const next = STEP_STATUS[Math.min(step, 2)];
  await sql`update companies set status = case when status in ('new','researched','demo_ready','contacted','followup_1') then ${next} else status end,
    last_contacted_at = now(), updated_at = now() where id = ${companyId}`;
}

export async function markSentManually(id: string, actor: Actor) {
  const [m] = await sql`update messages set status = 'sent', sent_at = now() where id = ${id} and status in ('draft','approved') returning company_id, step`;
  if (m) { await afterSend(m.company_id, m.step); await logActivity(actor, 'marked DM as sent', 'message', id); }
}

export function emailFooter(companyId: string, footerAddress: string) {
  const url = `${publicUrl()}/unsubscribe/${unsubscribeToken(companyId)}`;
  return { url, text: `\n\n—\n${footerAddress}\nNot interested? Unsubscribe here: ${url}` };
}

export async function sentToday(): Promise<number> {
  const [r] = await sql`select count(*)::int n from messages where channel = 'email' and status = 'sent' and direction = 'out'
    and sent_at >= date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo'`;
  return r.n;
}

/** Sends approved, due emails within the daily cap. Honors unsubscribes, replies and day gaps. */
export async function sendDueEmails(actor: Actor = SYSTEM): Promise<{ sent: number; failed: number; skipped: number; capLeft: number; note?: string }> {
  const s = await getSettings();
  if (!emailProvider()) return { sent: 0, failed: 0, skipped: 0, capLeft: 0, note: 'No email sender configured (RESEND_API_KEY or SMTP_*).' };
  if (!linksArePublic()) return { sent: 0, failed: 0, skipped: 0, capLeft: 0, note: NOT_PUBLIC };
  let left = Math.max(0, s.outreach.dailyEmailCap - (await sentToday()));
  const due = await sql`select m.*, c.status c_status, c.unsubscribed, c.name c_name, ct.email to_email
    from messages m join companies c on c.id = m.company_id left join contacts ct on ct.id = m.contact_id
    where m.channel = 'email' and m.direction = 'out' and m.status = 'approved' and m.scheduled_at <= now()
    order by m.step asc, m.scheduled_at asc limit 200`;
  let sent = 0, failed = 0, skipped = 0;
  for (const m of due) {
    if (left <= 0) break;
    const blocked = m.unsubscribed || STOP.includes(m.c_status) || !m.to_email;
    const supp = m.to_email ? (await sql`select 1 from suppression where email = lower(${m.to_email})`).length > 0 : true;
    if (blocked || supp) { await sql`update messages set status = 'skipped' where id = ${m.id}`; skipped++; continue; }
    if (m.step > 0) {
      const [prev] = await sql`select status from messages where company_id = ${m.company_id} and channel = 'email' and step = ${m.step - 1} and direction = 'out' order by created_at desc limit 1`;
      if (prev?.status !== 'sent') continue; // wait until the previous step actually went out
    }
    try {
      const f = emailFooter(m.company_id, s.outreach.footerAddress);
      const r = await sendMail({
        to: m.to_email, subject: m.subject || `A website demo for ${m.c_name}`, text: withPublicLinks(m.body) + f.text,
        headers: { 'List-Unsubscribe': `<${f.url}>, <mailto:${env('OUTREACH_FROM').match(/<(.+)>/)?.[1] ?? env('OUTREACH_FROM')}?subject=unsubscribe>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      });
      await sql`update messages set status = 'sent', sent_at = now(), provider_id = ${r.id}, error = null where id = ${m.id}`;
      await afterSend(m.company_id, m.step);
      sent++; left--;
      await logActivity(actor, `sent email step ${m.step} to ${m.c_name}`, 'message', m.id);
    } catch (e) {
      failed++;
      await sql`update messages set status = 'failed', error = ${errMsg(e)} where id = ${m.id}`;
    }
  }
  return { sent, failed, skipped, capLeft: left };
}

export async function suppress(email: string, reason: string) {
  await sql`insert into suppression (email, reason) values (lower(${email}), ${reason}) on conflict (email) do nothing`;
}

export async function unsubscribeCompany(companyId: string, via: string) {
  await sql`update companies set unsubscribed = true, status = 'unsubscribed', updated_at = now() where id = ${companyId}`;
  const emails = await sql`select email from contacts where company_id = ${companyId} and email is not null`;
  for (const e of emails) await suppress(e.email, via);
  await sql`update messages set status = 'skipped' where company_id = ${companyId} and direction = 'out' and status in ('draft','approved')`;
  await logActivity({ type: 'system', name: via }, 'unsubscribed', 'company', companyId);
}

/** Inbound reply from any source (webhook, Gmail sync, manual paste). Classifies, updates the lead, stops the sequence. */
export async function handleInbound(p: { from?: string; companyId?: string; channel?: 'email' | 'instagram' | 'whatsapp' | 'linkedin'; subject?: string; body: string }, actor: Actor = SYSTEM) {
  let companyId = p.companyId;
  let contactId: string | null = null;
  if (!companyId && p.from) {
    const email = (p.from.match(/<([^>]+)>/)?.[1] ?? p.from).trim().toLowerCase();
    const [ct] = await sql`select id, company_id from contacts where lower(email) = ${email} limit 1`;
    if (ct) { companyId = ct.company_id; contactId = ct.id; }
  }
  if (!companyId) return { matched: false as const };
  const { cls, summary } = await classifyReply(p.body);
  await sql`insert into messages (company_id, contact_id, channel, direction, subject, body, status, reply_class, replied, sent_at)
    values (${companyId}, ${contactId}, ${p.channel ?? 'email'}, 'in', ${p.subject ?? null}, ${p.body}, 'received', ${cls}, true, now())`;
  await sql`update messages set replied = true where company_id = ${companyId} and direction = 'out' and status = 'sent' and replied = false and step = (
      select max(step) from messages where company_id = ${companyId} and direction = 'out' and status = 'sent')`;
  await sql`update messages set status = 'skipped' where company_id = ${companyId} and direction = 'out' and status in ('draft','approved')`;
  const apply = async (status: string) => sql`update companies set status = ${status}, updated_at = now() where id = ${companyId} and status not in ('meeting_booked','meeting_confirmed','deposit_paid','in_progress','delivered','paid_full')`;
  if (cls === 'unsubscribe') await unsubscribeCompany(companyId, 'reply');
  else if (cls === 'not_interested') await apply('lost');
  else if (cls === 'out_of_office') { /* keep sequence state */ }
  else await apply('replied');
  await logActivity(actor, `reply classified: ${cls} — ${summary}`, 'company', companyId, { cls });

  if (cls !== 'out_of_office') {
    const [who] = await sql`select name from companies where id = ${companyId}`;
    await notify({ kind: 'reply', title: `${who.name} replied`, body: summary || p.body.slice(0, 300), href: `/leads/${companyId}` });
  }

  let draftId: string | null = null;
  if (cls === 'interested' || cls === 'question') {
    const s = await getSettings();
    const [c] = await sql`select name, language, (select slug from demos where company_id = companies.id order by created_at desc limit 1) slug from companies where id = ${companyId}`;
    const body = await draftReply({ lang: c.language, name: c.name, theirMessage: p.body, bookingUrl: s.brand.bookingUrl || env('CAL_BOOKING_URL'), demoUrl: c.slug ? demoUrl(c.slug) : undefined });
    const [d] = await sql`insert into messages (company_id, contact_id, channel, step, subject, body, status, created_by)
      values (${companyId}, ${contactId}, ${p.channel ?? 'email'}, 9, ${p.subject ? 'Re: ' + p.subject.replace(/^re:\s*/i, '') : null}, ${body}, 'draft', 'seifo-reply-agent') returning id`;
    draftId = d.id;
  }
  return { matched: true as const, companyId, cls: cls as ReplyClass, summary, draftId };
}

/** Send a single approved reply (step 9) right away — used for "interested" replies. */
export async function sendReplyNow(id: string, actor: Actor) {
  const [m] = await sql`select m.*, ct.email to_email, c.name c_name from messages m join companies c on c.id = m.company_id left join contacts ct on ct.id = m.contact_id where m.id = ${id}`;
  if (!m?.to_email) throw new Error('No recipient email for this message');
  if (!linksArePublic()) throw new Error(NOT_PUBLIC);
  const s = await getSettings();
  const f = emailFooter(m.company_id, s.outreach.footerAddress);
  const r = await sendMail({ to: m.to_email, subject: m.subject || `Re: ${m.c_name}`, text: withPublicLinks(m.body) + f.text });
  await sql`update messages set status = 'sent', sent_at = now(), provider_id = ${r.id} where id = ${id}`;
  await logActivity(actor, 'sent reply', 'message', id);
}
