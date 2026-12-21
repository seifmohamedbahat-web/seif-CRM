// Runs against a private in-memory Postgres that already holds other tables with clashing names, like the real Supabase project.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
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
const { parseDomains } = await import('../src/lib/integrations/namecheap');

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
    calls.push({ url: u, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : null });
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
