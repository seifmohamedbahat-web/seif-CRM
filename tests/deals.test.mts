// The deal of a client website: price, what is paid, its links, and what a change does to the lead. Private database.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54387;
Object.assign(process.env, { DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'x'.repeat(40), APP_URL: 'http://localhost:3000' });
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { saveDeal, dealsFor, siteAndDeal, ownDemo } = await import('../src/lib/deals');
const { recordPayment } = await import('../src/lib/income');
const { runTool } = await import('../src/lib/agents/tools');

let db: PGlite, server: PGLiteSocketServer;
before(async () => {
  db = await PGlite.create();
  await db.exec('create schema crm; set search_path to crm;');
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 5 });
  await server.start();
  await applySchema(sql, process.env.DATABASE_URL!);
  globalThis.fetch = (async () => { throw new Error('no network in this test'); }) as typeof fetch;
});
after(async () => { await sql.end(); await server.stop(); await db.close(); });
beforeEach(async () => { await sql`truncate companies, contacts, demos, payments, meetings, client_projects, activity_log, notifications cascade`; });
const lead = async (name: string, status = 'contacted') => (await sql`insert into companies (name, status, website, has_website) values (${name}, ${status}, 'https://old.example', true) returning id`)[0].id as string;
const company = async (id: string) => { const [c] = await sql`select status, is_client from companies where id = ${id}`; return [c.status, c.is_client]; };

test('a deal goes from offer to delivered, and the lead moves with it', async () => {
  const c = await lead('Nile Cafe');
  const id = await saveDeal({ companyId: c, name: 'Website', scope: 'Five pages and booking', price: 12000, currency: 'EGP', deposit: 6000, due: '2027-01-15', status: 'offer', live: 'https://nile.example' });
  assert.deepEqual(await company(c), ['contacted', false]); // an offer is not a sale yet
  await recordPayment({ companyId: c, kind: 'deposit', amount: 6000, currency: 'EGP', by: 'T' });
  let [d] = await dealsFor(c);
  assert.deepEqual([d.status, d.price, d.paid, d.left, d.due, d.live_url, d.scope], ['in_progress', 12000, 6000, 6000, '2027-01-15', 'https://nile.example', 'Five pages and booking']);
  assert.deepEqual(await company(c), ['deposit_paid', true]);
  await saveDeal({ id, status: 'delivered' }); // only what is given changes
  [d] = await dealsFor(c);
  assert.deepEqual([d.status, d.price, d.name, !!d.delivered_at], ['delivered', 12000, 'Website', true]);
  assert.deepEqual(await company(c), ['delivered', true]);
  await recordPayment({ companyId: c, kind: 'balance', amount: 7000, currency: 'EGP', by: 'T' });
  assert.equal((await dealsFor(c))[0].left, 0); assert.deepEqual(await company(c), ['paid_full', true]);
});

test('a lost deal keeps its reason, and the lead is lost only when nothing else is open', async () => {
  const c = await lead('Gym'), a = await saveDeal({ companyId: c, name: 'Site', price: 5000, status: 'offer' }), b = await saveDeal({ companyId: c, name: 'Shop', price: 9000, status: 'offer' });
  await saveDeal({ id: a, status: 'lost', lostReason: 'Too expensive' }); assert.deepEqual(await company(c), ['contacted', false]);
  await saveDeal({ id: b, status: 'lost' }); assert.deepEqual(await company(c), ['lost', false]);
  const [x] = await sql`select lost_reason, closed_at is not null closed from client_projects where id = ${a}`; assert.deepEqual({ ...x }, { lost_reason: 'Too expensive', closed: true });
});

test('wrong input is refused in plain words', async () => {
  const c = await lead('X');
  await assert.rejects(saveDeal({ companyId: c, name: '' }), /name/i); await assert.rejects(saveDeal({ companyId: c, name: 'A', price: -1 }), /price/i);
  await assert.rejects(saveDeal({ companyId: c, name: 'A', live: 'javascript:alert(1)' }), /https/); await assert.rejects(saveDeal({ companyId: c, name: 'A', status: 'won' as never }), /status/i);
  await assert.rejects(saveDeal({ companyId: c, name: 'A', due: 'soon' }), /date/i); await assert.rejects(saveDeal({ id: '00000000-0000-0000-0000-000000000000', price: 1 }), /not exist/);
});

test('your own site can be the demo: the link stays the same, and an empty one brings the built demo back', async () => {
  const c = await lead('Dental'); await sql`insert into demos (company_id, slug, config, html) values (${c}, 'dental', '{}', '<p>built</p>')`;
  assert.equal(await ownDemo(c, 'https://dental-demo.vercel.app'), 'dental');
  let [r] = await sql`select dm.*, dl.*, c.website from companies c ${siteAndDeal()} where c.id = ${c}`;
  assert.deepEqual([r.demo_slug, r.demo_own, r.demo_views, r.deal_id], ['dental', 'https://dental-demo.vercel.app', 0, null]);
  await ownDemo(c, ''); [r] = await sql`select demo_own from companies c ${siteAndDeal()} where c.id = ${c}`; assert.equal(r.demo_own, null);
  await assert.rejects(ownDemo(c, 'ftp://x'), /https/);
  const d = await lead('New one'), slug = await ownDemo(d, 'https://new.example'); assert.match(slug!, /^new-one/); // a lead without a demo gets one
  await ownDemo(d, ''); assert.equal((await sql`select 1 from demos where company_id = ${d}`).length, 0); // and nothing empty stays behind
});

test('the assistant reads and changes a deal', async () => {
  const u = { id: '', name: 'Seif', role: 'owner' as const, email: 'x@example.test' }, c = await lead('Nile Cafe');
  assert.equal((await runTool('save_deal', { lead: 'Nile Cafe', name: 'Website', price: 8000, status: 'in_progress' }, u)).ok, true);
  assert.equal((await dealsFor(c)).length, 1);
  await runTool('save_deal', { lead: 'nile', price: 9000 }, u); // the only deal is the one that is meant
  const got = JSON.stringify(await runTool('get_deal', { lead: 'Nile Cafe' }, u)); assert.match(got, /9000/); assert.equal((await dealsFor(c)).length, 1);
  await lead('Nile Gym'); const two = await runTool('save_deal', { lead: 'nile', price: 1 }, u); assert.equal(two.ok, false); assert.match(JSON.stringify(two), /Nile Cafe.*Nile Gym|Nile Gym.*Nile Cafe/); // it asks, it does not guess
  assert.equal((await runTool('get_deal', { lead: 'Nile Cafe' }, { ...u, role: 'sales' })).ok, false);
  await sql`insert into meetings (company_id, title, starts_at) values (${c}, 'Demo review', now() + interval '1 day')`;
  assert.match(JSON.stringify(await runTool('list_meetings', {}, u)), /Demo review.*Nile Cafe/); assert.match(JSON.stringify(await runTool('list_meetings', { when: 'tomorrow' }, u)), /Demo review/); assert.doesNotMatch(JSON.stringify(await runTool('list_meetings', { when: 'yesterday' }, u)), /Demo review/);
  const n = await runTool('get_numbers', { about: 'deals', dates: '30' }, u); assert.match(JSON.stringify(n), /"active":1/); assert.equal((await runTool('get_numbers', { about: 'money' }, { ...u, role: 'sales' })).ok, false);
});
