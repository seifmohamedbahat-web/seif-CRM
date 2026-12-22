// Consultations: the calls people book on your Cal.com page, who came, and what they paid.
// With the Cal.com sign-in or a key the CRM reads every booking. With a webhook a new one arrives the same second.
import { look, sql } from './db';
import { has } from './env';
import { jfetch } from './integrations/http';
import { callTool } from './integrations/mcp';
import { access, SERVICES } from './integrations/signin';
import { createMeeting, type NewMeeting } from './meetings';
import { logActivity, SYSTEM, type Actor } from './activity';
import { notify } from './notify';
import { recordPayment } from './income';
import { upsertLead } from './agents/leads';
import { markClient } from './clients';
import { inPounds, rates } from './fx';
import { bucketOf, within } from './period';
import { buckets, type Range } from './range';
import { fmtDate, money } from './util';

/** A booking from Cal.com is one, unless you say it is not. A meeting added by hand is one only when you say so. */
export const isConsultation = () => sql`coalesce(m.consultation, m.source = 'cal.com')`;
/** It took place, unless it was marked as a no-show. */
const TOOK_PLACE = () => sql`not m.cancelled and m.attended is distinct from false and coalesce(m.ends_at, m.starts_at) <= now()`;

export type Booking = {
  uid: string; /** The number it had before it was moved. */ before?: string | null; title: string; type?: string | null; start: string; end?: string | null; link?: string | null;
  name?: string | null; email?: string | null; phone?: string | null; price?: number | null; currency?: string | null; cancelled?: boolean; absent?: boolean;
};

/** Saves a booking once. Null in `b` never wipes what is already known. */
export async function saveBooking(b: Booking): Promise<{ id: string; created: boolean; companyId: string | null }> {
  const email = b.email?.trim().toLowerCase() || null;
  const [ct] = email ? await sql`select company_id from contacts where lower(email) = ${email} limit 1` : [];
  if (b.before && b.before !== b.uid) await sql`update meetings set external_id = ${b.uid} where external_id = ${b.before} and not exists (select 1 from meetings where external_id = ${b.uid})`;
  // Cal.com also puts the call in Google Calendar. If that copy arrived first, it becomes this booking.
  if (email) await sql`update meetings set external_id = ${b.uid}, source = 'cal.com' where id = (select id from meetings where source = 'google' and starts_at = ${b.start} and lower(attendee_email) = ${email} limit 1) and not exists (select 1 from meetings where external_id = ${b.uid})`;
  const price = b.price && b.price > 0 ? b.price : null;
  const [r] = await sql`insert into meetings (company_id, title, starts_at, ends_at, link, attendee_email, guest_name, guest_phone, event_type, price, currency, cancelled, attended, source, external_id)
    values (${ct?.company_id ?? null}, ${b.title}, ${b.start}, ${b.end ?? null}, ${b.link ?? null}, ${email}, ${b.name ?? null}, ${b.phone ?? null}, ${b.type ?? null}, ${price}, ${price ? (b.currency ?? 'usd').toUpperCase() : null}, ${!!b.cancelled}, ${b.absent ? false : null}, 'cal.com', ${b.uid})
    on conflict (external_id) do update set starts_at = excluded.starts_at, ends_at = coalesce(excluded.ends_at, excluded.starts_at + (meetings.ends_at - meetings.starts_at)), link = coalesce(excluded.link, meetings.link), cancelled = excluded.cancelled, attended = coalesce(excluded.attended, meetings.attended),
      guest_name = coalesce(excluded.guest_name, meetings.guest_name), guest_phone = coalesce(excluded.guest_phone, meetings.guest_phone), event_type = coalesce(excluded.event_type, meetings.event_type), price = coalesce(excluded.price, meetings.price), currency = coalesce(excluded.currency, meetings.currency),
      company_id = coalesce(meetings.company_id, excluded.company_id)
    returning id, company_id, (xmax = 0) created`;
  return { id: r.id, created: r.created, companyId: r.company_id };
}

// ───── What Cal.com sends by itself ─────
type Hook = {
  uid?: string; bookingUid?: string; rescheduleUid?: string; title?: string; eventTitle?: string; type?: string; startTime?: string; endTime?: string; length?: number; price?: number; currency?: string; smsReminderNumber?: string;
  attendees?: { email?: string; name?: string; noShow?: boolean }[]; responses?: Record<string, { value?: unknown }>; metadata?: { videoCallUrl?: string }; videoCallData?: { url?: string };
};
/** Prices at Cal.com are in the smallest unit of the currency. */
const cents = (n?: number) => (n && n > 0 ? n / 100 : null);
const announce = (did: 'booked' | 'moved', who: string | null | undefined, start: string, what: string | null | undefined, price?: number, currency?: string) =>
  notify({ kind: 'meeting', title: `${who || 'Somebody'} ${did} a call: ${fmtDate(start)}`, body: `${what || 'Consultation'}${cents(price) ? `, ${money(cents(price)!, (currency ?? 'usd').toUpperCase())}` : ''}`, href: '/consultations' });

export async function onCalEvent(event: string, p: Hook): Promise<void> {
  const uid = p.uid ?? p.bookingUid;
  if (!uid) return;
  const guest = p.attendees?.[0], said = (k: string) => (typeof p.responses?.[k]?.value === 'string' ? (p.responses[k].value as string) : null);
  const save = (cancelled = false) => saveBooking({
    uid, before: p.rescheduleUid, title: p.title ?? p.eventTitle ?? 'Consultation', type: p.eventTitle ?? p.type, start: p.startTime!, end: p.endTime ?? (p.length ? new Date(Date.parse(p.startTime!) + p.length * 60_000).toISOString() : null),
    link: p.videoCallData?.url ?? p.metadata?.videoCallUrl, name: guest?.name, email: guest?.email, phone: said('attendeePhoneNumber') ?? said('phone') ?? p.smsReminderNumber, price: cents(p.price), currency: p.currency, cancelled,
  });
  switch (event) {
    case 'BOOKING_CREATED': case 'BOOKING_RESCHEDULED': {
      if (!p.startTime) return;
      const m = await save();
      if (m.companyId) {
        await sql`update companies set status = 'meeting_booked', updated_at = now() where id = ${m.companyId} and status in ('new','researched','demo_ready','contacted','followup_1','followup_2','replied')`;
        await sql`update messages set status = 'skipped' where company_id = ${m.companyId} and direction = 'out' and status in ('draft','approved')`;
      }
      if (m.created || event === 'BOOKING_RESCHEDULED') await announce(event === 'BOOKING_CREATED' ? 'booked' : 'moved', guest?.name ?? guest?.email, p.startTime, p.eventTitle ?? p.title, p.price, p.currency);
      await logActivity(SYSTEM, `meeting ${event === 'BOOKING_CREATED' ? 'booked' : 'rescheduled'} via Cal.com`, 'company', m.companyId ?? undefined, { startTime: p.startTime });
      return;
    }
    case 'BOOKING_PAID': {
      const m = p.startTime ? await save() : (await sql`select id, company_id "companyId" from meetings where external_id = ${uid}`)[0] as { id: string; companyId: string | null } | undefined;
      if (!m || !cents(p.price) || (await sql`select 1 from payments where meeting_id = ${m.id}`).length) return;
      await recordPayment({ meetingId: m.id, companyId: m.companyId, source: 'consultation', kind: 'other', amount: cents(p.price)!, currency: (p.currency ?? 'usd').toUpperCase(), method: 'Cal.com', note: p.eventTitle ?? p.title ?? null, by: 'Cal.com' });
      await notify({ kind: 'payment', title: `Consultation paid: ${money(cents(p.price)!, (p.currency ?? 'usd').toUpperCase())}`, body: guest?.name ?? guest?.email, href: '/consultations' });
      return;
    }
    case 'BOOKING_CANCELLED': case 'BOOKING_REJECTED': await sql`update meetings set cancelled = true where external_id = ${uid}`; return;
    // Cal.com sends this when somebody is marked as absent, and again when that is taken back.
    case 'BOOKING_NO_SHOW_UPDATED': if (p.attendees?.length) await sql`update meetings set attended = ${!p.attendees.some((a) => a.noShow)} where external_id = ${uid}`; return;
  }
}

// ───── Reading every booking, with the sign-in or with a key ─────
const V2 = 'https://api.cal.com/v2';
let readAt = 0;
type ApiType = { id: number; title: string; price?: number; currency?: string };
type ApiBooking = { createdAt?: string; uid: string; title: string; status: string; start: string; end: string; eventTypeId?: number; eventType?: { slug?: string }; meetingUrl?: string; location?: string; attendees?: { name?: string; email?: string; absent?: boolean; phoneNumber?: string }[] };

/** The list inside an answer, however deep the service wrapped it. */
const listIn = <T>(r: unknown, deep = 2): T[] => (Array.isArray(r) ? r : r && typeof r === 'object' && deep ? Object.values(r).map((v) => listIn<T>(v, deep - 1)).find((l) => l.length) ?? [] : []);
/** A key opens Cal.com's API. The sign-in opens only its server for AI apps, which gives the same lists. */
async function reader(): Promise<{ types: () => Promise<ApiType[]>; page: (skip: number) => Promise<ApiBooking[]> }> {
  const a = await access('cal');
  if (a.token) {
    const ask = async <T>(tool: string, args?: Parameters<typeof callTool>[3]) => listIn<T>(await callTool(`${SERVICES.cal.mcp}?toolsets=bookings,event-types`, a.token, tool, args));
    return { types: () => ask('get_event_types'), page: (skip) => ask('get_bookings', (accepts) => ({ ...(accepts.take && { take: 100 }), ...(accepts.skip && { skip }) })) };
  }
  const get = async <T>(path: string, version: string) => (await jfetch<{ data: T[] }>(V2 + path, { headers: { authorization: `Bearer ${a.key}`, 'cal-api-version': version } })).data;
  return { types: () => get('/event-types', '2024-06-14'), page: (skip) => get(`/bookings?take=100&skip=${skip}&status=upcoming,recurring,past,cancelled,unconfirmed`, '2024-08-13') };
}
/** Every booking of the account. At most every five minutes unless asked by hand. A new one is announced. */
export async function syncCal(force = false): Promise<{ bookings: number }> {
  if (!has('CAL_API_KEY') || (!force && Date.now() - readAt < 300_000)) return { bookings: 0 };
  readAt = Date.now();
  const cal = await reader(), types = new Map((await cal.types()).map((t) => [t.id, t]));
  let n = 0, first = '';
  for (let skip = 0; skip < 2000; skip += 100) {
    const page = await cal.page(skip);
    if (!page.length || page[0].uid === first) break; // the end, or a server that cannot turn the page
    first = page[0].uid;
    for (const b of page) {
      const t = types.get(b.eventTypeId ?? -1), g = b.attendees?.[0], link = b.meetingUrl ?? b.location;
      const gone = ['cancelled', 'rejected'].includes(b.status);
      const saved = await saveBooking({ uid: b.uid, title: b.title, type: t?.title ?? b.eventType?.slug, start: b.start, end: b.end, link: link && /^https?:/.test(link) ? link : null, name: g?.name, email: g?.email, phone: g?.phoneNumber, price: cents(t?.price), currency: t?.currency, cancelled: gone, absent: g?.absent });
      if (saved.created && !gone && b.createdAt && Date.now() - Date.parse(b.createdAt) < 864e5 && Date.parse(b.start) > Date.now()) await announce('booked', g?.name ?? g?.email, b.start, t?.title ?? b.title, t?.price, t?.currency);
    }
    n += page.length;
    if (page.length < 100) break;
  }
  return { bookings: n };
}

// ───── By hand ─────
export type NewConsultation = Omit<NewMeeting, 'meet' | 'invite' | 'guest'> & { type?: string | null; guestName?: string | null; guestEmail?: string | null; guestPhone?: string | null; price?: number | null; currency?: string | null; meet?: boolean };
export async function addConsultation(c: NewConsultation, actor: Actor = SYSTEM): Promise<string> {
  if (c.price != null && !(c.price >= 0 && c.price < 1e9)) throw new Error('The price is not a number');
  const { id } = await createMeeting({ ...c, guest: c.guestEmail, meet: !!c.meet, invite: false }, actor);
  await sql`update meetings set consultation = true, guest_name = ${c.guestName ?? null}, guest_phone = ${c.guestPhone ?? null}, event_type = ${c.type ?? null}, price = ${c.price || null}, currency = ${c.price ? c.currency ?? 'EGP' : null} where id = ${id}`;
  return id;
}

/** Your word wins over where the meeting came from. */
export const setConsultation = (id: string, on: boolean) => sql`update meetings set consultation = ${on} where id = ${id}`;
/** Somebody who booked a call becomes a client, with the call and what they paid for it. */
export async function guestToClient(id: string): Promise<string> {
  const [m] = await sql`select * from meetings where id = ${id}`;
  if (!m) throw new Error('This consultation does not exist any more');
  let company = m.company_id as string | null;
  if (!company) {
    if (!m.guest_name && !m.attendee_email) throw new Error('This call has no name or email. Add the client by hand.');
    company = (await upsertLead({ name: m.guest_name ?? m.attendee_email, contactName: m.guest_name, email: m.attendee_email, phone: m.guest_phone, source: 'other' })).id;
    await sql`update meetings set company_id = ${company} where company_id is null and (id = ${id} or (attendee_email is not null and lower(attendee_email) = ${m.attendee_email?.toLowerCase() ?? null}))`;
    await sql`update payments p set company_id = ${company} from meetings t where t.id = p.meeting_id and t.company_id = ${company} and p.company_id is null`;
  }
  await markClient(company!);
  return company!;
}

/** You saw the money. One payment for each consultation. */
export async function payConsultation(id: string, p: { amount: number; currency: string; method?: string | null; by: string }): Promise<string> {
  const [m] = await sql`select m.*, exists (select 1 from payments where meeting_id = m.id) paid from meetings m where id = ${id}`;
  if (!m) throw new Error('This consultation does not exist any more');
  if (m.paid) throw new Error('This consultation is already paid');
  const payment = await recordPayment({ meetingId: id, companyId: m.company_id, source: 'consultation', kind: 'other', note: [m.event_type ?? m.title, m.guest_name].filter(Boolean).join(' · '), ...p });
  if (!m.price) await sql`update meetings set price = ${p.amount}, currency = ${p.currency} where id = ${id}`;
  return payment;
}

// ───── Numbers ─────
type Sum = { currency: string; total: number };
export async function consultationStats(r: Pick<Range, 'from' | 'to'>) {
  const [[n], money, unpaid, types] = await Promise.all([
    look`select count(*)::int booked, count(*) filter (where ${TOOK_PLACE()})::int held, count(*) filter (where ${TOOK_PLACE()} and m.attended is null)::int unmarked, count(*) filter (where not m.cancelled and m.attended = false)::int "noShow", count(*) filter (where m.cancelled)::int cancelled,
      count(*) filter (where not m.cancelled and coalesce(m.ends_at, m.starts_at) > now())::int upcoming, count(distinct m.company_id) filter (where c.is_client)::int clients
      from meetings m left join companies c on c.id = m.company_id where ${isConsultation()} and ${within('m.starts_at', r)}`,
    look`select currency, sum(amount)::float total, count(*)::int count from payments where source = 'consultation' and ${within('paid_at', r)} group by 1 order by 2 desc`,
    look`select m.currency, sum(m.price)::float total from meetings m where ${isConsultation()} and ${TOOK_PLACE()} and m.price > 0 and not exists (select 1 from payments p where p.meeting_id = m.id) and ${within('m.starts_at', r)} group by 1`,
    look`select coalesce(m.event_type, 'Other') type, count(*)::int booked, count(*) filter (where ${TOOK_PLACE()})::int held, count(p.id)::int paid, (select json_agg(x) from (select currency, sum(amount)::float total from payments where source = 'consultation' and meeting_id = any(array_agg(m.id)) group by 1) x) money
      from meetings m left join payments p on p.meeting_id = m.id where ${isConsultation()} and ${within('m.starts_at', r)} group by 1 order by 2 desc limit 20`,
  ]);
  const paid = money.reduce((x, y) => x + y.count, 0);
  return {
    ...(n as unknown as { booked: number; held: number; unmarked: number; noShow: number; cancelled: number; upcoming: number; clients: number }),
    noShowRate: n.held + n.noShow ? Math.round((n.noShow / (n.held + n.noShow)) * 100) : null, paid,
    money: money.map(({ currency, total }) => ({ currency, total })) as Sum[], unpaid: unpaid.map((x) => ({ ...x })) as Sum[], average: money.map((x) => ({ currency: x.currency, total: Math.round(x.total / x.count) })) as Sum[],
    types: types as unknown as { type: string; booked: number; held: number; paid: number; money: Sum[] | null }[],
  };
}
/** Calls and money over time, for the charts. Money in pounds at today's rates. */
export async function consultationPoints(r: Range) {
  const [calls, paid, { rates: fx }, [f]] = await Promise.all([
    look`select ${bucketOf('m.starts_at', r.step)} k, count(*) filter (where not m.cancelled and m.attended is distinct from false)::int held, count(*) filter (where m.cancelled or m.attended = false)::int lost from meetings m where ${isConsultation()} and ${within('m.starts_at', r)} group by 1`,
    look`select ${bucketOf('paid_at', r.step)} k, currency, sum(amount)::float total from payments where source = 'consultation' and ${within('paid_at', r)} group by 1, 2`,
    rates(),
    look`select to_char(min(m.starts_at), 'YYYY-MM-DD') first from meetings m where ${isConsultation()}`,
  ]);
  return buckets(r, f.first).map((b) => ({
    ...b, calls: { held: Number(calls.find((c) => c.k === b.key)?.held ?? 0), lost: Number(calls.find((c) => c.k === b.key)?.lost ?? 0) },
    money: Math.round(paid.filter((p) => p.k === b.key).reduce((n, p) => n + (inPounds(p.total, p.currency, fx) ?? 0), 0)),
  }));
}
/** The kinds of calls so far with their last price, to fill the form. */
export const callTypes = async () => (await look`select distinct on (event_type) event_type name, price::float price, currency from meetings m where ${isConsultation()} and event_type is not null order by event_type, price is null, created_at desc limit 20`).map((x) => ({ ...x })) as { name: string; price: number | null; currency: string | null }[];
