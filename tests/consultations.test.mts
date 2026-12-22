// Cal.com bookings as consultations: what they cost, who came, and the money. Private database, a fake Cal.com.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54389, SECRET = 'cal-secret';
for (const k of Object.keys(process.env)) if (/^(CAL|GEMINI|OPENROUTER)_/.test(k)) delete process.env[k];
Object.assign(process.env, { DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'x'.repeat(40), APP_URL: 'http://localhost:3000', CAL_WEBHOOK_SECRET: SECRET });
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { POST } = await import('../src/app/api/webhooks/cal/route');
const { consultationStats, addConsultation, payConsultation, syncCal } = await import('../src/lib/consultations');
const { rangeOf } = await import('../src/lib/range');

const all = rangeOf({ range: 'all' });
let db: PGlite, server: PGLiteSocketServer;
let answer: (u: URL) => unknown = () => null;
const asked: { url: URL; headers: Headers }[] = [];
before(async () => {
  db = await PGlite.create();
  await db.exec('create schema crm; set search_path to crm;');
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 5 });
  await server.start();
  await applySchema(sql, process.env.DATABASE_URL!); await applySchema(sql, process.env.DATABASE_URL!);
  globalThis.fetch = (async (u: string, init: RequestInit = {}) => { const url = new URL(String(u)); asked.push({ url, headers: new Headers(init.headers) }); const a = answer(url); return a ? Response.json(a) : new Response('no', { status: 404 }); }) as typeof fetch;
});
after(async () => { await sql.end(); await server.stop(); await db.close(); });
beforeEach(async () => { asked.length = 0; answer = () => null; await sql`truncate companies, contacts, payments, meetings, notifications, settings cascade`; });

const send = (triggerEvent: string, payload: object, secret = SECRET) => { const body = JSON.stringify({ triggerEvent, createdAt: new Date().toISOString(), payload }); return POST(new Request('http://x/api/webhooks/cal', { method: 'POST', body, headers: { 'x-cal-signature-256': createHmac('sha256', secret).update(body).digest('hex') } })); };
const booking = (o: object = {}) => ({ uid: 'u1', type: 'shopify-consultation', eventTitle: 'Shopify consultation', title: 'Shopify consultation between Seif and Mona', startTime: '2026-12-20T13:00:00Z', endTime: '2026-12-20T13:45:00Z', length: 45, price: 2500, currency: 'usd', status: 'ACCEPTED', attendees: [{ email: 'Mona@example.test', name: 'Mona Ali' }], responses: { attendeePhoneNumber: { value: '+201000000000' } }, metadata: { videoCallUrl: 'https://meet.example/x' }, ...o });
const one = async () => { const [m] = await sql`select title, event_type, guest_name, guest_phone, attendee_email, price::float price, currency, attended, cancelled, starts_at, ends_at, link, company_id from meetings`; return m; };

test('a booking arrives with its type, guest, length and price, once, and only with the right signature', async () => {
  assert.equal((await send('BOOKING_CREATED', booking(), 'wrong')).status, 401);
  assert.equal((await send('BOOKING_CREATED', booking())).status, 200); await send('BOOKING_CREATED', booking());
  const m = await one();
  assert.deepEqual([m.event_type, m.guest_name, m.guest_phone, m.attendee_email, m.price, m.currency, m.link], ['Shopify consultation', 'Mona Ali', '+201000000000', 'mona@example.test', 25, 'USD', 'https://meet.example/x']);
  assert.deepEqual([m.starts_at.toISOString(), m.ends_at.toISOString()], ['2026-12-20T13:00:00.000Z', '2026-12-20T13:45:00.000Z']);
  assert.equal((await sql`select 1 from meetings`).length, 1);
  assert.equal((await sql`select title from notifications where kind = 'client'`).length + (await sql`select title from notifications where title ilike '%Mona Ali%'`).length > 0, true);
});

test('Cal.com says it was paid: the money is recorded once, as a consultation', async () => {
  await send('BOOKING_CREATED', booking()); await send('BOOKING_PAID', booking({ paymentId: 7 })); await send('BOOKING_PAID', booking({ paymentId: 7 }));
  const pays = await sql`select amount::float amount, currency, source, method, meeting_id is not null linked from payments`;
  assert.deepEqual(pays.map((p) => ({ ...p })), [{ amount: 25, currency: 'USD', source: 'consultation', method: 'Cal.com', linked: true }]);
});

test('moved, not shown up, held, cancelled', async () => {
  await send('BOOKING_CREATED', booking());
  await send('BOOKING_RESCHEDULED', booking({ uid: 'u2', rescheduleUid: 'u1', startTime: '2026-12-27T13:00:00Z', endTime: '2026-12-27T13:45:00Z' })); // Cal.com gives a moved booking a new number
  assert.equal((await sql`select 1 from meetings`).length, 1);
  assert.equal((await one()).starts_at.toISOString(), '2026-12-27T13:00:00.000Z');
  await send('BOOKING_NO_SHOW_UPDATED', { message: 'x', bookingUid: 'u2', attendees: [{ email: 'mona@example.test', noShow: true }] });
  assert.equal((await one()).attended, false);
  await send('MEETING_ENDED', booking({ uid: 'u2' })); assert.equal((await one()).attended, false); // the end of the time does not mean that somebody came
  await send('BOOKING_NO_SHOW_UPDATED', { message: 'x', bookingUid: 'u2', attendees: [{ email: 'mona@example.test', noShow: false }] });
  assert.equal((await one()).attended, true);
  await send('BOOKING_CANCELLED', booking({ uid: 'u2' })); assert.equal((await one()).cancelled, true);
});

test('past bookings come from the Cal.com key, page by page, with the price of their type', async () => {
  process.env.CAL_API_KEY = 'cal_test';
  const b = (i: number, o: object = {}) => ({ id: i, uid: `p${i}`, title: `Call ${i}`, status: 'accepted', start: '2026-10-01T10:00:00Z', end: '2026-10-01T10:30:00Z', duration: 30, eventTypeId: 5, eventType: { id: 5, slug: 'call' }, absentHost: false, attendees: [{ name: `G${i}`, email: `g${i}@example.test`, absent: false }], meetingUrl: 'https://meet.example/1', ...o });
  answer = (u) => (u.pathname === '/v2/event-types' ? { status: 'success', data: [{ id: 5, title: 'Paid call', price: 1000, currency: 'usd', lengthInMinutes: 30 }] }
    : u.pathname === '/v2/bookings' ? { status: 'success', data: u.searchParams.get('skip') === '0' ? Array.from({ length: 100 }, (_, i) => b(i)) : [b(100, { status: 'cancelled' }), b(101, { attendees: [{ name: 'Late', email: 'late@example.test', absent: true }] })] } : null);
  assert.deepEqual(await syncCal(true), { bookings: 102 });
  assert.equal(asked[0].headers.get('authorization'), 'Bearer cal_test'); assert.ok(asked.every((a) => a.headers.get('cal-api-version')));
  const [r] = await sql`select count(*)::int n, count(*) filter (where cancelled)::int gone, count(*) filter (where attended = false)::int absent, min(price)::float price, min(event_type) type from meetings`;
  assert.deepEqual({ ...r }, { n: 102, gone: 1, absent: 1, price: 10, type: 'Paid call' });
  await syncCal(true); assert.equal((await sql`select 1 from meetings`).length, 102);
  delete process.env.CAL_API_KEY;
});

test('with the Cal.com sign-in the bookings come without a key, asked the way its server wants to be asked, and a new one is announced', async () => {
  const { encrypt } = await import('../src/lib/crypto'), { loadStoredKeys } = await import('../src/lib/stored-keys');
  await sql`insert into integrations (provider, secret, meta, status) values ('signin:cal', ${encrypt(JSON.stringify({ access: 'c-1', client: { id: 'c' } }))}, ${sql.json({ key: 'CAL_API_KEY', token: 'https://mcp.cal.com/oauth/token', until: null })}, 'connected')`; await loadStoredKeys(true);
  const old = globalThis.fetch, calls: { name: string; args: any }[] = [], soon = new Date(Date.now() + 2 * 864e5).toISOString();
  let pages: object[][] = [Array.from({ length: 100 }, (_, i) => ({ uid: `s${i}`, title: 'Old call', status: 'accepted', start: '2026-10-01T10:00:00Z', end: '2026-10-01T10:30:00Z', createdAt: '2026-09-30T10:00:00Z', eventTypeId: 5, attendees: [{ name: 'G', email: `s${i}@example.test` }] })), [{ uid: 'new', title: 'Call', status: 'accepted', start: soon, end: soon, createdAt: new Date().toISOString(), eventTypeId: 5, attendees: [{ name: 'Mona Adel', email: 'mona@example.test' }] }]];
  globalThis.fetch = (async (u: string, init: RequestInit = {}) => {
    assert.match(String(u), /^https:\/\/mcp\.cal\.com\/mcp(\?|$)/); assert.equal((init.headers as Record<string, string>).authorization, 'Bearer c-1');
    const m = JSON.parse(String(init.body)), say = (id: number, o: unknown) => Response.json({ id, result: o });
    if (m.method === 'initialize') return say(m.id, { protocolVersion: '2025-06-18' });
    if (m.method === 'tools/list') return say(m.id, { tools: [{ name: 'get_event_types', inputSchema: { properties: {} } }, { name: 'get_bookings', inputSchema: { properties: { take: { type: 'number' }, skip: { type: 'number' }, status: { type: 'string' } } } }] });
    if (m.method !== 'tools/call') return new Response(null, { status: 202 });
    calls.push({ name: m.params.name, args: m.params.arguments });
    return say(m.id, { content: [{ type: 'text', text: JSON.stringify(m.params.name === 'get_event_types' ? { status: 'success', data: [{ id: 5, title: 'Paid call', price: 2000, currency: 'usd' }] } : { status: 'success', data: { bookings: pages[(m.params.arguments.skip ?? 0) / 100] ?? [] } }) }] });
  }) as typeof fetch;
  try {
    assert.deepEqual(await syncCal(true), { bookings: 101 }); assert.deepEqual(calls.filter((c) => c.name === 'get_bookings').map((c) => c.args), [{ take: 100, skip: 0 }, { take: 100, skip: 100 }]);
    const [r] = await sql`select count(*)::int n, min(price)::float price, min(event_type) type from meetings`; assert.deepEqual({ ...r }, { n: 101, price: 20, type: 'Paid call' });
    const told = await sql`select title from notifications where kind = 'meeting'`; assert.equal(told.length, 1, 'the old ones are not news'); assert.match(told[0].title, /Mona Adel booked a call/);
    await syncCal(true); assert.equal((await sql`select 1 from notifications where kind = 'meeting'`).length, 1, 'told once');
  } finally { globalThis.fetch = old; await sql`delete from integrations where provider = 'signin:cal'`; await loadStoredKeys(true); }
});

test('the numbers: held, no-shows, cancelled, money, still to be paid, and who became a client', async () => {
  const [c] = await sql`insert into companies (name, is_client) values ('Nile', true) returning id`;
  const add = async (o: { days: number; price?: number; attended?: boolean | null; cancelled?: boolean; companyId?: string }) => {
    const id = await addConsultation({ title: 'Consultation', at: '2026-01-01T10:00', minutes: 30, guestName: 'G', price: o.price ?? null, currency: 'EGP', companyId: o.companyId ?? null });
    await sql`update meetings set starts_at = now() + make_interval(days => ${o.days}), ends_at = now() + make_interval(days => ${o.days}, mins => 30), attended = ${o.attended ?? null}, cancelled = ${!!o.cancelled} where id = ${id}`; return id;
  };
  const paid = await add({ days: -3, price: 500, attended: true, companyId: c.id });
  await add({ days: -2, price: 700, attended: true }); await add({ days: -2, price: 700, attended: false }); await add({ days: -1, cancelled: true, price: 900 }); await add({ days: 3, price: 600 });
  await payConsultation(paid, { amount: 500, currency: 'EGP', method: 'InstaPay', by: 'T' });
  await assert.rejects(payConsultation(paid, { amount: 500, currency: 'EGP', by: 'T' }), /already/);
  await sql`insert into meetings (title, starts_at, source) values ('Demo review', now(), 'google')`; // a normal meeting is not a consultation
  const s = await consultationStats(all);
  assert.deepEqual([s.booked, s.held, s.noShow, s.cancelled, s.upcoming, s.clients], [5, 2, 1, 1, 1, 1]);
  assert.equal(s.noShowRate, 33);
  assert.deepEqual([s.money, s.unpaid], [[{ currency: 'EGP', total: 500 }], [{ currency: 'EGP', total: 700 }]]); // only calls that took place can still be owed
});

test('a booking that is also in Google Calendar is one meeting, whichever arrives first', async () => {
  const { syncCalendar } = await import('../src/lib/meetings');
  const event = { id: 'g1', status: 'confirmed', summary: 'Shopify consultation between Seif and Mona', start: { dateTime: '2026-12-20T13:00:00Z' }, end: { dateTime: '2026-12-20T13:45:00Z' }, hangoutLink: 'https://meet.google.com/abc', attendees: [{ email: 'mona@example.test' }] };
  await sql`insert into integrations (provider, secret, status) values ('google', ${(await import('../src/lib/crypto')).encrypt('refresh')}, 'connected') on conflict (provider) do nothing`;
  Object.assign(process.env, { GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' });
  answer = (u) => (u.hostname === 'oauth2.googleapis.com' ? { access_token: 't', expires_in: 3600 } : u.pathname.includes('/events') ? { items: [event] } : null);
  await syncCalendar(); await send('BOOKING_CREATED', booking()); await syncCalendar();
  const rows = await sql`select source, price::float price, guest_name from meetings`; assert.deepEqual(rows.map((r) => ({ ...r })), [{ source: 'cal.com', price: 25, guest_name: 'Mona Ali' }]);
  for (const k of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']) delete process.env[k];
});

test('a guest becomes a client with one press, and keeps the call and its money', async () => {
  const { guestToClient, setConsultation } = await import('../src/lib/consultations');
  await send('BOOKING_CREATED', booking()); await send('BOOKING_PAID', booking());
  const [m] = await sql`select id from meetings`, id = await guestToClient(m.id);
  const [c] = await sql`select c.name, c.phone, c.is_client, k.email, (select count(*)::int from meetings where company_id = c.id) calls, (select count(*)::int from payments where company_id = c.id) paid from companies c join contacts k on k.company_id = c.id where c.id = ${id}`;
  assert.deepEqual({ ...c }, { name: 'Mona Ali', phone: '+201000000000', is_client: true, email: 'mona@example.test', calls: 1, paid: 1 });
  assert.equal(await guestToClient(m.id), id); assert.equal((await sql`select 1 from companies`).length, 1);
  await setConsultation(m.id, false); assert.equal((await consultationStats(all)).booked, 0); // a normal meeting that came through Cal.com
});
