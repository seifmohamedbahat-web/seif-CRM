import { sql } from '../db';
import { logActivity, SYSTEM, type Actor } from '../activity';
import { getSettings, type Settings } from '../settings';
import { env } from '../env';
import { linksArePublic, publicUrl, withPublicLinks } from '../local';
import { sign, safeEqual } from '../crypto';
import { leadSender, writeToLead } from '../integrations/email';
import { gmailBounces, gmailRepliesFrom, googleStatus } from '../integrations/google';
import { ensureDemo } from './demo';
import { draftMessage, draftReply } from './copy';
import { classifyReply, type ReplyClass } from './classify';
import { errMsg, plainError } from '../util';
import { notify } from '../notify';
import { studyLead } from './study';

export const unsubscribeToken = (companyId: string) => `${companyId}.${sign('unsub:' + companyId)}`;
export function parseUnsubscribeToken(t: string): string | null {
  const [id, sig] = t.split('.');
  return id && sig && safeEqual(sig, sign('unsub:' + id)) ? id : null;
}
/** What still keeps emails from going out, in words for the owner. Null when everything is ready. */
export async function cannotSend(): Promise<{ why: string; needs: string } | null> {
  if (!linksArePublic()) return { needs: 'the CRM to be online', why: 'Emails are held: the demo and unsubscribe links point at your own computer, so nobody else can open them. Put the CRM online and set its address in Connections → Public address.' };
  if (!(await leadSender())) return { needs: 'Google to be connected', why: 'Emails are held: there is no mailbox to write from yet. Press Connect Google in Connections, and they go out from your own Gmail.' };
  return null;
}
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
  const drafts = await Promise.all(steps.map((step) => draftMessage({
    name: c.name, contactName: contact?.name, industry: c.industry, city: c.city, rating: c.rating ? Number(c.rating) : null, reviews: c.reviews_count,
    source: c.source, language: c.language, channel, step, demoUrl: url, study,
  })));
  let created = 0;
  for (const step of steps) {
    const d = drafts[step];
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
  await sql`update messages set status = 'approved', error = null, scheduled_at = coalesce(scheduled_at, now()) where id = ${id} and status in ('draft','failed')`;
  await logActivity(actor, 'approved message', 'message', id);
}
export async function approveForCompany(companyId: string, actor: Actor) {
  await sql`update messages set status = 'approved' where company_id = ${companyId} and direction = 'out' and status = 'draft'`;
  await logActivity(actor, 'approved sequence', 'company', companyId);
}
export async function rejectMessage(id: string, actor: Actor) {
  await sql`update messages set status = 'skipped' where id = ${id} and status in ('draft','approved','failed')`;
  await logActivity(actor, 'rejected message', 'message', id);
}
export async function editMessage(id: string, subject: string | null, body: string, actor: Actor) {
  await sql`update messages set subject = ${subject}, body = ${body} where id = ${id} and status in ('draft','approved','failed')`;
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

type Email = { id: string; company_id: string; step: number; subject: string | null; body: string; to_email: string; c_name: string };
async function deliver(m: Email, s: Settings, actor: Actor) {
  const f = emailFooter(m.company_id, s.outreach.footerAddress);
  const r = await writeToLead({
    to: m.to_email, subject: m.subject || (m.step === 9 ? `Re: ${m.c_name}` : `A website demo for ${m.c_name}`), text: withPublicLinks(m.body) + f.text,
    unsubscribe: `${publicUrl()}/api/unsubscribe?t=${unsubscribeToken(m.company_id)}`, name: s.outreach.senderName,
  });
  await sql`update messages set status = 'sent', sent_at = now(), provider_id = ${r.id}, error = null where id = ${m.id}`;
  if (m.step < 9) await afterSend(m.company_id, m.step);
  await logActivity(actor, m.step === 9 ? `sent a reply to ${m.c_name}` : `sent email step ${m.step} to ${m.c_name}`, 'message', m.id);
}

/** Why this one email failed, or null when it is the mailbox itself that refuses, which would happen to every email after it. */
function onlyThisOne(e: unknown): string | null {
  if ((e as Error)?.name === 'AbortError') return 'Your mailbox did not answer, so this email may have gone out. Look in your Sent folder before you try again.';
  return /^400 |^Bad address/.test(errMsg(e)) || (e as { code?: string })?.code === 'EENVELOPE' ? plainError(e) : null;
}

type SendResult = { sent: number; failed: number; skipped: number; capLeft: number; note?: string };
/** Sends approved, due emails within the daily cap. Honors unsubscribes, replies and day gaps. */
export async function sendDueEmails(actor: Actor = SYSTEM): Promise<SendResult> {
  const nothing = (note: string) => ({ sent: 0, failed: 0, skipped: 0, capLeft: 0, note });
  const block = await cannotSend();
  if (block) return nothing(block.why);
  // One run at a time, also when this computer and the online copy start together. A run that died frees its place after ten minutes.
  const [mine] = await sql`insert into integrations (provider, status) values ('outreach-run', 'running') on conflict (provider)
    do update set status = 'running', updated_at = now() where integrations.status <> 'running' or integrations.updated_at < now() - interval '10 minutes' returning provider`;
  if (!mine) return nothing('Emails are already going out. Look again in a minute.');
  try { return await sendRun(actor); } finally { await sql`update integrations set status = 'idle', updated_at = now() where provider = 'outreach-run'`; }
}

async function sendRun(actor: Actor): Promise<SendResult> {
  const s = await getSettings();
  let sent = 0, failed = 0, skipped = 0, left = Math.max(0, s.outreach.dailyEmailCap - (await sentToday()));
  // Answers first, so nobody who wrote back gets a follow-up.
  if ((await googleStatus()).connected) try { await readReplies(actor); } catch (e) { return { sent, failed, skipped, capLeft: left, note: `Nothing was sent, because your Gmail could not be read: ${plainError(e)}` }; }
  // The days count from when the email before it really went out, not from when it was written: an approval can come late.
  const [first, second] = s.outreach.followupDays;
  const due = await sql`select m.*, c.status c_status, c.unsubscribed, c.name c_name, ct.email to_email, exists (select 1 from suppression x where x.email = lower(ct.email)) suppressed
    from messages m join companies c on c.id = m.company_id left join contacts ct on ct.id = m.contact_id
    where m.channel = 'email' and m.direction = 'out' and m.status = 'approved' and m.scheduled_at <= now() and (m.step in (0, 9) or exists (
      select 1 from messages p where p.company_id = m.company_id and p.channel = 'email' and p.direction = 'out' and p.status = 'sent' and p.step = m.step - 1
        and p.sent_at <= now() + interval '12 hours' - make_interval(days => case m.step when 1 then ${first}::int else ${Math.max(1, second - first)}::int end)))
    order by (m.step = 9) desc, m.step, m.scheduled_at limit 200`;
  for (const m of due) {
    if (left <= 0) break;
    if (m.unsubscribed || m.suppressed || !m.to_email || (m.step < 9 && STOP.includes(m.c_status))) { await sql`update messages set status = 'skipped' where id = ${m.id}`; skipped++; continue; }
    try { await deliver(m as unknown as Email, s, actor); sent++; left--; }
    catch (e) {
      const why = onlyThisOne(e);
      if (!why) return { sent, failed, skipped, capLeft: left, note: `${sent ? `${sent} went out, then your mailbox stopped` : 'Your mailbox refused'}: ${plainError(e)}. The rest stay approved for the next run.` };
      failed++;
      await sql`update messages set status = 'failed', error = ${why} where id = ${m.id}`;
    }
  }
  return { sent, failed, skipped, capLeft: left };
}

/** Looks in your Gmail for answers from the leads you wrote to this month, and for addresses that do not exist. */
export async function readReplies(actor: Actor = SYSTEM): Promise<{ checked: number; new_replies: number }> {
  const wrote = await sql`select lower(ct.email) email, min(m.company_id::text) company from contacts ct join messages m on m.company_id = ct.company_id
    where m.direction = 'out' and m.status = 'sent' and m.channel = 'email' and ct.email is not null and m.sent_at > now() - interval '30 days' group by 1`;
  if (!wrote.length) return { checked: 0, new_replies: 0 };
  const lost = new Set(await gmailBounces());
  for (const w of wrote.filter((x) => lost.has(x.email))) {
    if (!(await sql`insert into suppression (email, reason) values (${w.email}, 'bounced') on conflict (email) do nothing returning email`).length) continue;
    await sql`update contacts set email_status = 'invalid' where lower(email) = ${w.email}`;
    await logActivity(actor, `${w.email} does not exist, so nothing more is sent to it`, 'company', w.company);
  }
  const found = await gmailRepliesFrom(wrote.map((w) => w.email));
  let n = 0;
  for (const m of found) {
    if ((await sql`select 1 from messages where direction = 'in' and provider_id = ${m.id}`).length) continue;
    if ((await handleInbound({ from: m.from, subject: m.subject, body: m.body, providerId: m.id }, actor)).matched) n++;
  }
  return { checked: found.length, new_replies: n };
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
export async function handleInbound(p: { from?: string; companyId?: string; channel?: 'email' | 'instagram' | 'whatsapp' | 'linkedin'; subject?: string; body: string; /** The id in Gmail, so the same answer is not saved twice. */ providerId?: string }, actor: Actor = SYSTEM) {
  let companyId = p.companyId;
  let contactId: string | null = null;
  if (!companyId && p.from) {
    const email = (p.from.match(/<([^>]+)>/)?.[1] ?? p.from).trim().toLowerCase();
    const [ct] = await sql`select id, company_id from contacts where lower(email) = ${email} limit 1`;
    if (ct) { companyId = ct.company_id; contactId = ct.id; }
  }
  if (!companyId) return { matched: false as const };
  // The Unsubscribe button of some mail programs sends an email with only this subject.
  const { cls, summary } = /^unsubscribe$/i.test(p.subject?.trim() ?? '') ? { cls: 'unsubscribe' as const, summary: 'Asked to unsubscribe' } : await classifyReply(p.body);
  await sql`insert into messages (company_id, contact_id, channel, direction, subject, body, status, reply_class, replied, sent_at, provider_id)
    values (${companyId}, ${contactId}, ${p.channel ?? 'email'}, 'in', ${p.subject ?? null}, ${p.body}, 'received', ${cls}, true, now(), ${p.providerId ?? null})`;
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

/** Sends one answer (step 9) to a lead who wrote back, right away. */
export async function sendReplyNow(id: string, actor: Actor) {
  const [m] = await sql`select m.*, ct.email to_email, c.name c_name from messages m join companies c on c.id = m.company_id left join contacts ct on ct.id = m.contact_id
    where m.id = ${id} and m.status in ('draft','approved','failed')`;
  if (!m) throw new Error('This reply was already sent or rejected');
  if (!m.to_email) throw new Error('No recipient email for this message');
  const block = await cannotSend();
  if (block) throw new Error(block.why);
  await deliver(m as unknown as Email, await getSettings(), actor).catch((e) => { throw new Error(onlyThisOne(e) ?? plainError(e)); });
}
