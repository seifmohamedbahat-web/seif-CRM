// Invoices, what the connectors cost, the details of a deal, the history of calls, and search. In memory (port 54426), nothing leaves this computer.
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
const url = 'postgres://postgres:postgres@127.0.0.1:54426/postgres';
Object.assign(process.env, { DATABASE_URL: url, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'x'.repeat(40) });
const db = await PGlite.create(); await db.exec('create schema crm; set search_path to crm;');
const server = new PGLiteSocketServer({ db, port: 54426, host: '127.0.0.1' }); await server.start();
const { sql } = await import('../src/lib/db'); await (await import('../src/lib/apply-schema')).applySchema(sql, url);
globalThis.fetch = (async () => new Response('{}', { status: 500 })) as typeof fetch;
const inv = await import('../src/lib/invoices'), deals = await import('../src/lib/deals'), costs = await import('../src/lib/costs'), conn = await import('../src/lib/connector-costs'), calls = await import('../src/lib/phone-calls'), { find } = await import('../src/lib/find'), { settleRequest } = await import('../src/lib/money-in');
after(async () => { await sql.end({ timeout: 1 }); await server.stop(); await db.close(); });
let mona = '';
beforeEach(async () => { await sql`truncate companies, client_projects, payments, payment_requests, expenses, subscriptions, phone_calls, notifications, settings restart identity cascade`; mona = (await sql`insert into companies (name, is_client) values ('Mona Flowers', true) returning id`)[0].id; });

test('an invoice has a number, the name of the client, and says whether it is paid', async () => {
  const a = await inv.createInvoice({ companyId: mona, title: 'Website deposit', amount: 5000, currency: 'EGP', due: '2027-02-01' }, 'Seif'), b = await inv.createInvoice({ clientName: 'Karim Adel', title: 'Logo', amount: 50, currency: 'USD' }, 'Seif');
  let l = await inv.invoices('2027-01-10'); assert.deepEqual(l.map((x) => [x.no, x.client, x.status]), [['INV-0002', 'Karim Adel', 'unpaid'], ['INV-0001', 'Mona Flowers', 'unpaid']]);
  assert.equal((await inv.invoices('2027-02-02')).find((x) => x.id === a.id)!.status, 'late'); await settleRequest(a.id, 'Seif', 'InstaPay');
  l = await inv.invoices('2027-02-02'); assert.equal(l.find((x) => x.id === a.id)!.status, 'paid'); assert.equal((await sql`select sum(amount)::float n from payments`)[0].n, 5000, 'it is counted as income once'); await assert.rejects(settleRequest(a.id, 'Seif'));
  assert.ok(b.token.length >= 20); await assert.rejects(inv.createInvoice({ title: 'x', amount: 5 }, 'Seif'), /client/i); await assert.rejects(inv.createInvoice({ companyId: mona, title: '', amount: 5 }, 'Seif')); await assert.rejects(inv.createInvoice({ companyId: mona, title: 'x', amount: 5, due: 'soon' }, 'Seif'));
});
test('a deal shows what is not on an invoice yet, and an invoice for a deal takes its client and its kind', async () => {
  const id = await deals.saveDeal({ companyId: mona, name: 'Store', kind: 'shopify', price: 20000, currency: 'EGP', status: 'in_progress' });
  assert.deepEqual((await inv.notInvoiced()).map((x) => [x.name, x.rest]), [['Store', 20000]]); const i = await inv.createInvoice({ projectId: id, title: 'Deposit', amount: 8000, currency: 'EGP' }, 'Seif');
  assert.equal((await inv.notInvoiced())[0].rest, 12000); await settleRequest(i.id, 'Seif'); assert.equal((await inv.notInvoiced())[0].rest, 12000, 'a paid one is not counted twice');
  const [p] = await sql`select source, project_id, company_id from payments`; assert.deepEqual([p.source, p.project_id, p.company_id], ['website_shopify', id, mona]);
});
test('a late invoice is told once', async () => { await inv.createInvoice({ companyId: mona, title: 'Rest', amount: 100, due: '2027-01-05' }, 'Seif'); await inv.tellLate('2027-01-05'); assert.equal((await sql`select 1 from notifications`).length, 0); await inv.tellLate('2027-01-06'); await inv.tellLate('2027-01-07'); assert.equal((await sql`select 1 from notifications`).length, 1); });

test('every connector has the history of what was paid for it', async () => {
  await conn.payConnector({ id: 'bland', name: 'Bland', amount: 5, currency: 'USD', date: '2026-12-23' }, 'Seif'); await conn.payConnector({ id: 'metricool', name: 'Metricool', amount: 18, currency: 'USD', date: '2026-12-01', every: 'month' }, 'Seif');
  await sql`insert into expenses (title, category, amount, currency) values ('Apify credits', 'Software and subscriptions', 10, 'USD'), ('Apify stickers', 'Office', 3, 'USD')`; await sql`insert into phone_calls (kind, period, attempt, state, price, starts_at) values ('daily', 'a', 1, 'answered', 0.3, '2026-12-20T08:00Z'), ('daily', 'b', 1, 'answered', 0.2, '2026-12-21T08:00Z')`;
  const h = await conn.connectorHistory([{ id: 'bland', name: 'Bland (calls your phone)' }, { id: 'metricool', name: 'Metricool (post on every network)' }, { id: 'apify', name: 'Apify (lead scraping)' }, { id: 'cal', name: 'Cal.com (consultations)' }]);
  assert.deepEqual(h.bland.map((x) => [x.title, x.amount, x.used]), [['Bland', 5, false], ['Calls in December 2026', 0.5, true]]); assert.equal(h.metricool.length, 1); assert.deepEqual(h.apify.map((x) => x.amount), [10]); assert.equal(h.cal, undefined);
  const [sub] = await costs.subscriptions('2026-12-23'); assert.deepEqual([sub.title, sub.next], ['Metricool', '2027-01-01']); await costs.renewSubscriptions('2027-01-02'); assert.equal((await conn.connectorHistory([{ id: 'metricool', name: 'Metricool' }])).metricool.length, 2, 'a renewal joins the history');
});
test('a deal keeps the details of its kind, and forgets what is not one', async () => {
  const id = await deals.saveDeal({ companyId: mona, name: 'Store', kind: 'shopify', details: { store: 'mona.myshopify.com', theme: 'Dawn', rubbish: 'x' } as never }); await deals.saveDeal({ id, details: { theme: 'Horizon' } });
  const d = (await deals.dealById(id))!; assert.deepEqual(d.details, { store: 'mona.myshopify.com', theme: 'Horizon' }); await deals.saveDeal({ id, details: { theme: '' } }); assert.deepEqual((await deals.dealById(id))!.details, { store: 'mona.myshopify.com' });
  assert.deepEqual(deals.dealLinks(d).map((l) => l.url), ['https://mona.myshopify.com', 'https://mona.myshopify.com/admin']);
});
test('a talk with Seifo inside the CRM stands in the history with its words', async () => {
  await calls.saveTalk([{ role: 'user', content: 'عندي كام ليد؟' }, { role: 'assistant', content: 'عندك تلاتة.' }], 42); await calls.saveTalk([], 9); await calls.saveTalk([{ role: 'assistant', content: 'أيوه يا سيف؟' }], 3);
  const l = await calls.callHistory(); assert.equal(l.length, 1, 'only when he said something'); assert.deepEqual([l[0].kind, l[0].state, l[0].seconds], ['talk', 'answered', 42]); assert.match(l[0].transcript!, /عندي كام ليد/); assert.match(l[0].transcript!, /^Seif: /);
});
test('search finds clients, deals and invoices, and only what the role may see', async () => {
  await deals.saveDeal({ companyId: mona, name: 'Flower store', price: 5, status: 'in_progress' }); await inv.createInvoice({ companyId: mona, title: 'Deposit', amount: 5 }, 'Seif');
  const all = await find('flower', 'owner'); assert.deepEqual(all.map((x) => x.kind).sort(), ['Client', 'Deal', 'Invoice']); assert.ok(all.every((x) => x.href.startsWith('/')));
  assert.deepEqual((await find('flower', 'sales')).map((x) => x.kind), ['Client']); assert.deepEqual(await find('flower', 'content'), []); assert.deepEqual(await find('f', 'owner'), []); assert.deepEqual(await find('%%%', 'owner'), []);
});
