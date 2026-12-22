// Runs against a private in-memory Postgres that already holds other tables with clashing names, like the real Supabase project.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyOf } from './unpack';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54391;
Object.assign(process.env, { DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' });
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { schemaOptions, dbSchema } = await import('../src/lib/db-schema');
const { createMeeting, cancelMeeting, syncCalendar } = await import('../src/lib/meetings');
const { encrypt } = await import('../src/lib/crypto');
const { runTool } = await import('../src/lib/agents/tools');
const { checkPayValue } = await import('../src/lib/payments');
const { parseDomains, domainNames, isDomain, listDomains } = await import('../src/lib/integrations/namecheap');

const me = { type: 'user' as const, name: 'Test' };
const owner = { id: '00000000-0000-0000-0000-000000000001', name: 'Test', email: 'o@example.test', role: 'owner' as const };
let db: PGlite, server: PGLiteSocketServer;
const calls: { url: string; method: string; body: Record<string, any> | null }[] = [];
let events: unknown[] = [];

before(async () => {
  db = await PGlite.create();
  await db.exec(`create table public.payments (id int); create table public.contacts (id int); insert into public.payments values (1); create schema crm; set search_path to crm;`);
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 5 });
  await server.start();
  await applySchema(sql, process.env.DATABASE_URL!);
  await applySchema(sql, process.env.DATABASE_URL!); // a second run must be harmless
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const u = String(url);
    if (u.includes('oauth2.googleapis.com')) return Response.json({ access_token: 't' });
    calls.push({ url: u, method: init.method ?? 'GET', body: init.body ? JSON.parse(bodyOf(init)) : null });
    if (init.method === 'POST') return Response.json({ id: 'ev1', hangoutLink: 'https://meet.google.com/aaa-bbbb-ccc', htmlLink: 'x', status: 'confirmed' });
    if (init.method === 'DELETE') return new Response(null, { status: 204 });
    return Response.json({ items: events });
  }) as typeof fetch;
});
after(async () => { await sql.end(); await server.stop(); await db.close(); });

test('the CRM keeps to its own schema and leaves existing tables alone', async () => {
  const [r] = await sql`select (select count(*)::int from public.payments) old, to_regclass('crm.followups') is not null mine, to_regclass('public.users') is null clean,
    (select count(*)::int from pg_tables where schemaname = 'crm' and not rowsecurity) no_rls`;
  assert.deepEqual({ ...r }, { old: 1, mine: true, clean: true, no_rls: 0 });
  assert.equal(schemaOptions('postgres://x@127.0.0.1/db').options, '--search_path=crm');
  delete process.env.DATABASE_SCHEMA;
  assert.equal(dbSchema('postgres://postgres.abc:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres'), 'crm');
  assert.equal(dbSchema('postgres://x@127.0.0.1/db'), 'public');
  process.env.DATABASE_SCHEMA = 'crm';
});

test('a Meet meeting is created in Cairo time, with the guest from the lead, and is not emailed unless asked', async () => {
  await assert.rejects(createMeeting({ companyId: null, title: 'x', at: '2027-01-10T15:00', minutes: 30, meet: true, invite: false }, me), /Connect Google/);
  await sql`insert into integrations (provider, secret, meta, status) values ('google', ${encrypt('refresh')}, ${sql.json({ email: 'me@example.test' })}, 'connected')`;
  const [c] = await sql`insert into companies (name) values ('Nile') returning id`;
  await sql`insert into contacts (company_id, email, is_primary) values (${c.id}, 'mona@example.test', true)`;
  const r = await createMeeting({ companyId: c.id, title: 'Kickoff', at: '2027-01-10T15:00', minutes: 45, meet: true, invite: false }, me);
  assert.equal(r.link, 'https://meet.google.com/aaa-bbbb-ccc');
  const call = calls.at(-1)!;
  assert.match(call.url, /conferenceDataVersion=1&sendUpdates=none/);
  assert.equal(call.body!.start.dateTime, '2027-01-10T13:00:00.000Z'); // 15:00 in Cairo is 13:00 UTC in January
  assert.equal(call.body!.end.dateTime, '2027-01-10T13:45:00.000Z');
  assert.deepEqual(call.body!.attendees, [{ email: 'mona@example.test' }]);
  assert.equal((await sql`select status from companies where id = ${c.id}`)[0].status, 'meeting_booked');
});

test('calendar sync matches leads by email, never duplicates, and picks up cancellations', async () => {
  events = [
    { id: 'ev1', status: 'confirmed', summary: 'Kickoff moved', hangoutLink: 'https://meet.google.com/aaa-bbbb-ccc', start: { dateTime: '2027-01-11T13:00:00Z' }, attendees: [{ email: 'mona@example.test' }] },
    { id: 'ev2', status: 'confirmed', summary: 'New call', hangoutLink: 'https://meet.google.com/zzz', start: { dateTime: '2027-01-12T13:00:00Z' }, attendees: [{ email: 'me@example.test', self: true }, { email: 'MONA@example.test' }] },
    { id: 'ev3', status: 'confirmed', summary: 'Dentist (private)', start: { dateTime: '2027-01-12T13:00:00Z' } },
  ];
  assert.deepEqual(await syncCalendar(), { added: 1, updated: 1 });
  assert.deepEqual(await syncCalendar(), { added: 0, updated: 2 });
  const rows = await sql`select title, company_id is not null matched from meetings order by starts_at`;
  assert.deepEqual(rows.map((r) => [r.title, r.matched]), [['Kickoff moved', true], ['New call', true]]);
  const [m] = await sql`select id from meetings where external_id = 'gcal:ev2'`;
  await cancelMeeting(m.id, true, me);
  assert.equal(calls.at(-1)!.method, 'DELETE');
  assert.equal((await sql`select cancelled from meetings where id = ${m.id}`)[0].cancelled, true);
});

test('the assistant finds and reads the owner\'s Google files, and nobody else can', async () => {
  const old = globalThis.fetch, asked: URL[] = [], file = (id: string, name: string, mimeType: string) => ({ id, name, mimeType, modifiedTime: '2026-12-20T10:00:00Z', webViewLink: `https://docs.google.com/${id}` });
  const doc = file('d'.repeat(30), 'Offer for Mona', 'application/vnd.google-apps.document'), sheet = file('s'.repeat(30), 'Prices', 'application/vnd.google-apps.spreadsheet'), video = file('v'.repeat(30), 'Clip', 'video/mp4');
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const u = new URL(String(url)); if (u.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 't' }); asked.push(u); assert.equal(init.method ?? 'GET', 'GET', 'reading changes nothing');
    if (u.pathname.endsWith('/export')) return new Response(u.searchParams.get('mimeType') === 'text/csv' ? 'Item,Price\nSite,500' : 'Dear Mona, the price is 500.');
    const one = [doc, sheet, video].find((f) => u.pathname.endsWith(f.id)); return Response.json(one ?? { files: u.searchParams.get('q')!.includes("Mona\\'s") ? [] : [doc, sheet] });
  }) as typeof fetch;
  try {
    const found = await runTool('find_google_files', { words: 'offer' }, owner); assert.deepEqual((found.result as { name: string; kind: string }[]).map((f) => [f.name, f.kind]), [['Offer for Mona', 'Doc'], ['Prices', 'Sheet']]); assert.match(asked[0].searchParams.get('q')!, /trashed = false and \(name contains 'offer' or fullText contains 'offer'\)/);
    assert.equal(((await runTool('read_google_file', { file: doc.id }, owner)).result as { text: string }).text, 'Dear Mona, the price is 500.'); assert.equal(((await runTool('read_google_file', { file: 'Prices' }, owner)).result as { name: string }).name, 'Offer for Mona', 'by name: the best match');
    assert.equal(((await runTool('read_google_file', { file: `https://docs.google.com/spreadsheets/d/${sheet.id}/edit#gid=0` }, owner)).result as { text: string }).text, 'Item,Price\nSite,500');
    assert.match(String((await runTool('read_google_file', { file: "Mona's" }, owner)).result), /No file/); assert.match(String((await runTool('read_google_file', { file: video.id }, owner)).result), /cannot be read/);
    assert.equal((await runTool('find_google_files', { words: 'x' }, { ...owner, role: 'content' })).ok, false);
  } finally { globalThis.fetch = old; }
});

test('the assistant can add clients and follow-ups, and other roles cannot', async () => {
  assert.equal((await runTool('add_client', { name: 'Delta Cafe' }, owner)).ok, true);
  const r = await runTool('add_followup', { title: 'Call', due_at: '2027-07-01T10:00', lead: 'Delta Cafe' }, owner);
  assert.equal(r.ok, true, String(r.result));
  assert.equal((await sql`select due_at from followups`)[0].due_at.toISOString(), '2027-07-01T07:00:00.000Z'); // summer time in Cairo
  const list = await runTool('list_clients', {}, owner);
  assert.equal((list.result as { name: string }[])[0].name, 'Delta Cafe');
  assert.equal((await runTool('list_followups', {}, { ...owner, role: 'content' })).ok, false);
});

test('a seed phrase or private key can never be saved as a wallet address', () => {
  assert.equal(checkPayValue('crypto', 'TJRabPrwbZy45sbavfcjinPJC18kjpRTv8'), null);
  assert.match(checkPayValue('crypto', 'a b c d e f g h i j k l')!, /seed phrase/);
  assert.match(checkPayValue('crypto', 'ab'.repeat(32))!, /private key/);
  assert.equal(checkPayValue('instapay', 'me@instapay'), null);
});

test('Namecheap answers are read, and its errors are shown', () => {
  const ok = '<ApiResponse Status="OK"><Domain ID="1" Name="seif.dev" User="u" Expires="03/09/2027" IsExpired="false" AutoRenew="true" /></ApiResponse>';
  assert.deepEqual(parseDomains(ok), [{ name: 'seif.dev', expires: '2027-03-09', expired: false, autoRenew: true }]);
  assert.throws(() => parseDomains('<ApiResponse Status="ERROR"><Errors><Error Number="1">Invalid request IP</Error></Errors></ApiResponse>'), /Invalid request IP/);
});

test('domains without the Namecheap API: names are cleaned and the public registry gives the dates', async () => {
  assert.deepEqual(domainNames(' https://Shop.com/cart, www.other.net\nshop.com '), ['shop.com', 'other.net']);
  assert.deepEqual(['shop.com', 'a.co.uk', 'shop', 'a b.com', '-x.com', '127.0.0.1'].map(isDomain), [true, true, false, false, false, false]);
  const real = globalThis.fetch;
  process.env.NAMECHEAP_DOMAINS = 'late.net, shop.com, x.zz';
  globalThis.fetch = (async (u: string) => Response.json(u.includes('iana.org') ? { services: [[['com', 'net'], ['http://old.test/', 'https://registry.test/v1/']]] } : u === 'https://registry.test/v1/domain/shop.com'
    ? { status: ['client transfer prohibited'], events: [{ eventAction: 'registration', eventDate: '2026-01-02T00:00:00Z' }, { eventAction: 'expiration', eventDate: '2099-01-02T10:00:00Z' }] }
    : { status: ['client hold'], events: [{ eventAction: 'expiration', eventDate: '2020-05-06T00:00:00Z' }] })) as typeof fetch;
  try {
    const [x, late, shop] = await listDomains(); // one name without a date never hides the others
    assert.match(x.note!, /\.zz has no public list/);
    assert.deepEqual([late, shop], [{ name: 'late.net', expires: '2020-05-06', expired: true, onHold: true }, { name: 'shop.com', expires: '2099-01-02', expired: false, onHold: false }]);
    globalThis.fetch = (async () => new Response('', { status: 404 })) as typeof fetch;
    assert.equal((await listDomains())[1].note, 'Nobody owns this name');
  } finally { globalThis.fetch = real; delete process.env.NAMECHEAP_DOMAINS; }
});

test('gross and net profit: project costs, running costs, months in Cairo time, and currencies only joined at typed rates', async () => {
  const { profit } = await import('../src/lib/money');
  const { cleanCategory, statements } = await import('../src/lib/profit');
  const { saveSetting } = await import('../src/lib/settings');
  await sql`insert into payments (kind, amount, currency, paid_at) values ('deposit', 10000, 'EGP', '2026-03-10T10:00:00Z'), ('balance', 5000, 'EGP', '2026-03-31T22:30:00Z'), ('balance', 100, 'USD', '2026-03-12T10:00:00Z')`;
  const add = (a: Record<string, unknown>) => runTool('add_expense', { date: '2026-03-15', ...a }, owner);
  assert.deepEqual((await add({ title: 'Theme', amount: 2500, category: 'freelancers' })).result, { ok: true, category: 'Freelancers', kind: 'project cost' });
  assert.deepEqual((await add({ title: 'Ads', amount: 1500.5, category: 'ADS' })).result, { ok: true, category: 'Ads', kind: 'running cost' });
  await add({ title: 'Vercel', amount: 20, currency: 'usd', category: 'قهوة' });
  for (const bad of [{ title: 'x', amount: -5 }, { title: 'x', amount: 5, currency: 'XXX' }, { title: 'x', amount: 5, date: '2026-13-45' }]) assert.equal((await add(bad)).ok, false);
  assert.equal((await runTool('add_expense', { title: 'x', amount: 1 }, { ...owner, role: 'sales' })).ok, false);
  const march = await profit('2026-03');
  // The payment at 22:30 UTC on 31 March arrived on 1 April in Cairo.
  assert.deepEqual(march.each[0], { currency: 'EGP', revenue: 10000, direct: 2500, gross: 7500, running: 1500.5, net: 5999.5, grossMargin: 75, netMargin: 60 });
  assert.deepEqual([march.each[1].currency, march.each[1].net], ['USD', 80]);
  assert.equal(march.total, null);
  await saveSetting('finance', { rates: { USD: 50 } });
  const { total } = await profit('2026-03');
  assert.deepEqual([total!.revenue, total!.gross, total!.net], [15000, 12500, 9999.5]);
  assert.equal((await profit('2026-04')).each[0].revenue, 5000);
  assert.deepEqual(statements([], [{ currency: 'EGP', amount: 10 }])[0], { currency: 'EGP', revenue: 0, direct: 0, gross: 0, running: 10, net: -10, grossMargin: null, netMargin: null });
  assert.equal(cleanCategory('  '), 'Other'); assert.equal(cleanCategory('قهوة'), 'قهوة');
  await assert.rejects(profit("2026' or 1=1"), /month like/);
});
