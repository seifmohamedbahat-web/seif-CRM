// Meetings live in the CRM and, when Google is connected, in your Google Calendar with a Meet link.
import { sql } from './db';
import { logActivity, type Actor } from './activity';
import { TZ } from './util';
import * as google from './integrations/google';

export type NewMeeting = { companyId: string | null; title: string; /** Local Cairo time, e.g. 2026-12-24T15:00 */ at: string; minutes: number; link?: string | null; guest?: string | null; notes?: string | null; meet: boolean; invite: boolean };

export async function createMeeting(m: NewMeeting, actor: Actor) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(m.at)) throw new Error('Pick a date and time');
  const minutes = Math.min(Math.max(m.minutes || 30, 5), 480);
  // The time typed in the form is Cairo time, whatever timezone the server runs in.
  const [t] = await sql`select (${m.at}::timestamp at time zone ${TZ}) s, (${m.at}::timestamp at time zone ${TZ}) + make_interval(mins => ${minutes}) e`;
  let guest = m.guest?.trim().toLowerCase() || null;
  if (!guest && m.companyId) guest = (await sql`select email from contacts where company_id = ${m.companyId} and email is not null order by is_primary desc limit 1`)[0]?.email ?? null;
  if (guest && !/^\S+@\S+\.\S+$/.test(guest)) throw new Error('Guest email is not valid');
  let link = m.link?.trim() || null, externalId: string | null = null;
  if (link && !/^https?:\/\//i.test(link)) throw new Error('The meeting link must start with https://');
  if (m.meet) {
    if (!(await google.googleStatus()).connected) throw new Error('Connect Google first (Connections), then the Meet link is created for you.');
    const ev = await google.createMeetEvent({ title: m.title, start: new Date(t.s).toISOString(), end: new Date(t.e).toISOString(), notes: m.notes ?? undefined, guest: guest ?? undefined, invite: m.invite });
    link = ev.link; externalId = 'gcal:' + ev.id;
  }
  const [r] = await sql`insert into meetings (company_id, title, starts_at, ends_at, link, attendee_email, notes, source, external_id)
    values (${m.companyId}, ${m.title}, ${t.s}, ${t.e}, ${link}, ${guest}, ${m.notes ?? null}, ${m.meet ? 'google' : 'manual'}, ${externalId}) returning id`;
  if (m.companyId) await sql`update companies set status = 'meeting_booked', updated_at = now() where id = ${m.companyId} and status in ('new','researched','demo_ready','contacted','followup_1','followup_2','replied')`;
  await logActivity(actor, `added meeting: ${m.title}`, 'company', m.companyId ?? undefined);
  return { id: r.id as string, link };
}

export async function cancelMeeting(id: string, notify: boolean, actor: Actor) {
  const [m] = await sql`select * from meetings where id = ${id}`;
  if (!m) throw new Error('Meeting not found');
  if (m.external_id?.startsWith('gcal:')) await google.cancelEvent(m.external_id.slice(5), notify).catch((e) => { if (!/^(404|410) /.test(String(e?.message))) throw e; });
  await sql`update meetings set cancelled = true where id = ${id}`;
  await logActivity(actor, `cancelled meeting: ${m.title ?? ''}`, 'company', m.company_id ?? undefined);
}

/** Brings video meetings from Google Calendar into the CRM and matches them to leads by guest email. */
export async function syncCalendar() {
  let added = 0, updated = 0;
  for (const e of await google.listMeetEvents()) {
    // Cal.com writes its bookings in the calendar too. They are already here, with more details.
    if (e.guests.length && (await sql`select 1 from meetings where source = 'cal.com' and starts_at = ${e.start} and lower(attendee_email) in ${sql(e.guests)}`).length) continue;
    const [ct] = e.guests.length ? await sql`select company_id, lower(email) email from contacts where lower(email) in ${sql(e.guests)} limit 1` : [];
    const [r] = await sql`insert into meetings (company_id, title, starts_at, ends_at, link, attendee_email, source, external_id, cancelled)
      values (${ct?.company_id ?? null}, ${e.title}, ${e.start}, ${e.end}, ${e.link}, ${ct?.email ?? e.guests[0] ?? null}, 'google', ${'gcal:' + e.id}, ${e.cancelled})
      on conflict (external_id) do update set title = excluded.title, starts_at = excluded.starts_at, ends_at = excluded.ends_at, link = excluded.link, cancelled = excluded.cancelled, company_id = coalesce(meetings.company_id, excluded.company_id)
      returning (xmax = 0) inserted`;
    if (r.inserted) added++; else updated++;
  }
  return { added, updated };
}
