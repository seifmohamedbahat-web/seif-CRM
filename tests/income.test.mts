// Where money comes from: affiliate commissions, Shopify Partner, websites and consultations. Private database, fake services.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyOf } from './unpack';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54390;
for (const k of Object.keys(process.env)) if (/^(IMPACT|SHOPIFY|GEMINI|OPENROUTER)_/.test(k)) delete process.env[k];
Object.assign(process.env, { DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'x'.repeat(40), APP_URL: 'http://localhost:3000' });
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { bySource, recordPayment, syncEarnings } = await import('../src/lib/income');
const { profit } = await import('../src/lib/money');
const { rates } = await import('../src/lib/fx');
const { rangeOf } = await import('../src/lib/range');
const { saveSetting } = await import('../src/lib/settings');
const { runTool } = await import('../src/lib/agents/tools');

const owner = { id: '00000000-0000-0000-0000-000000000001', name: 'Test', email: 'o@example.test', role: 'owner' as const };
let db: PGlite, server: PGLiteSocketServer;
let answer: (url: string, init: RequestInit) => Response | null = () => null;
const asked: { url: string; body: string }[] = [];
before(async () => {
  db = await PGlite.create();
  await db.exec('create schema crm; set search_path to crm;');
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 5 });
  await server.start();
  await applySchema(sql, process.env.DATABASE_URL!); await applySchema(sql, process.env.DATABASE_URL!);
  globalThis.fetch = (async (u: string, init: RequestInit = {}) => { asked.push({ url: String(u), body: bodyOf(init) }); return answer(String(u), init) ?? new Response('nothing here', { status: 500 }); }) as typeof fetch;
});
after(async () => { await sql.end(); await server.stop(); await db.close(); });
beforeEach(async () => { asked.length = 0; answer = () => null; await sql`truncate companies, payments, earnings, client_projects, settings, meetings cascade`; });
const all = rangeOf({ range: 'all' }), client = async (name = 'Nile', status = 'replied') => (await sql`insert into companies (name, status) values (${name}, ${status}) returning id`)[0].id as string;
const earn = (id: string, source: string, amount: number, state: string, at: string) => sql`insert into earnings (external_id, source, amount, currency, state, at) values (${id}, ${source}, ${amount}, 'USD', ${state}, ${at})`;
const plain = (rows: { source: string; currency: string; total: number }[]) => rows.map((r) => `${r.source} ${r.total} ${r.currency}`).sort();

test('every payment has one source, and commissions count only after they are approved', async () => {
  await recordPayment({ kind: 'deposit', amount: 3000, currency: 'EGP', by: 'T' }); // nothing said = a website
  await recordPayment({ kind: 'other', amount: 50, currency: 'USD', by: 'T', source: 'consultation' });
  await earn('a1', 'shopify_affiliate', 58, 'approved', '2026-11-01T10:00:00Z'); await earn('a2', 'shopify_affiliate', 99, 'pending', '2026-11-02T10:00:00Z'); await earn('a3', 'shopify_affiliate', 70, 'reversed', '2026-11-02T10:00:00Z');
  await earn('p1', 'shopify_partner', 20, 'approved', '2026-11-03T10:00:00Z');
  const { rows, pending } = await bySource(all);
  assert.deepEqual(plain(rows), ['consultation 50 USD', 'shopify_affiliate 58 USD', 'shopify_partner 20 USD', 'website_custom 3000 EGP']);
  assert.deepEqual(plain(pending), ['shopify_affiliate 99 USD']);
  await assert.rejects(recordPayment({ kind: 'other', amount: 5, currency: 'USD', by: 'T', source: 'lottery' as never }), /source/);
});

test('a payout of commissions is not counted a second time, but older payouts from before the connection are', async () => {
  await earn('a1', 'shopify_affiliate', 58, 'approved', '2026-10-01T10:00:00Z');
  await recordPayment({ kind: 'other', amount: 58, currency: 'USD', by: 'T', source: 'shopify_affiliate', at: new Date('2026-11-15T10:00:00Z') }); // impact.com sent the money of October
  await recordPayment({ kind: 'other', amount: 30, currency: 'USD', by: 'T', source: 'shopify_affiliate', at: new Date('2026-02-01T10:00:00Z') }); // before the first commission the CRM knows
  await recordPayment({ kind: 'other', amount: 10, currency: 'USD', by: 'T', source: 'shopify_partner', at: new Date('2026-11-15T10:00:00Z') }); // Partner is not connected, so this is the only record
  assert.deepEqual(plain((await bySource(all)).rows), ['shopify_affiliate 88 USD', 'shopify_partner 10 USD']);
  const p = await profit('2026-11');
  assert.deepEqual(p.each.map((s) => [s.currency, s.revenue]), [['USD', 10]]);
});

test('a payment finds the open deal of the client, moves the lead on, and never guesses between two deals', async () => {
  const id = await client();
  const deal = async (name: string, status = 'in_progress') => (await sql`insert into client_projects (company_id, name, price, currency, status) values (${id}, ${name}, 9000, 'EGP', ${status}) returning id`)[0].id;
  const shop = await deal('Shop'); await deal('Old one', 'handed_over'); await deal('No thanks', 'lost');
  const a = await recordPayment({ companyId: id, kind: 'deposit', amount: 4000, currency: 'EGP', by: 'T' });
  assert.equal((await sql`select project_id from payments where id = ${a}`)[0].project_id, shop);
  const [c] = await sql`select status, is_client from companies where id = ${id}`;
  assert.deepEqual([c.status, c.is_client], ['deposit_paid', true]);
  const talk = await recordPayment({ companyId: id, kind: 'other', amount: 500, currency: 'EGP', by: 'T', source: 'consultation' });
  assert.equal((await sql`select project_id from payments where id = ${talk}`)[0].project_id, null); // a consultation is not part of the website
  await deal('Second');
  const b = await recordPayment({ companyId: id, kind: 'balance', amount: 100, currency: 'EGP', by: 'T' });
  assert.equal((await sql`select project_id from payments where id = ${b}`)[0].project_id, null);
  const offer = await client('Offer Co'), [o] = await sql`insert into client_projects (company_id, name, status) values (${offer}, 'Shop', 'offer') returning id`;
  await recordPayment({ companyId: offer, kind: 'deposit', amount: 1, currency: 'EGP', by: 'T' });
  assert.equal((await sql`select status from client_projects where id = ${o.id}`)[0].status, 'in_progress'); // paid, so the offer was accepted
});

test('commissions and Partner earnings are read page by page, updated when they change, and one broken service does not stop the other', async () => {
  Object.assign(process.env, { IMPACT_ACCOUNT_SID: 'IRx', IMPACT_AUTH_TOKEN: 't', SHOPIFY_PARTNER_ID: '1', SHOPIFY_PARTNER_TOKEN: 'p' });
  let state = 'PENDING';
  const node = (id: string, o: object) => ({ cursor: `c${id}`, node: { __typename: 'ReferralTransaction', id: `gid://${id}`, createdAt: '2026-12-01T10:00:00Z', amount: { amount: '20.50', currencyCode: 'USD' }, referred: { name: 'Shop A', myshopifyDomain: 'a.myshopify.com' }, ...o } });
  answer = (u, i) => {
    if (u.includes('api.impact.com')) return Response.json({ Actions: [{ Id: '1.2.3', CampaignName: 'Shopify', State: state, Payout: '58.00', Currency: 'USD', EventDate: '2026-12-01T10:00:00Z', ActionTrackerName: 'New merchant' }] });
    if (u.includes('partners.shopify.com')) return String(i.body).includes('after: \\"c1\\"') ? Response.json({ data: { transactions: { pageInfo: { hasNextPage: false }, edges: [node('2', { __typename: 'ReferralAdjustment', amount: { amount: '-5.00', currencyCode: 'USD' } })] } } }) : Response.json({ data: { transactions: { pageInfo: { hasNextPage: true }, edges: [node('1', {})] } } });
    return null;
  };
  assert.deepEqual(await syncEarnings(true), { saved: 3, problems: [] });
  assert.deepEqual(plain((await bySource(all)).rows), ['shopify_partner 15.5 USD']);
  assert.deepEqual(plain((await bySource(all)).pending), ['shopify_affiliate 58 USD']);
  assert.deepEqual(await syncEarnings(), { saved: 0, problems: [] }); // not again within the hour
  state = 'APPROVED';
  await syncEarnings(true);
  assert.equal((await sql`select count(*)::int n from earnings`)[0].n, 3);
  assert.deepEqual(plain((await bySource(all)).rows), ['shopify_affiliate 58 USD', 'shopify_partner 15.5 USD']);
  const good = answer; answer = (u, i) => (u.includes('impact') ? new Response('no', { status: 401 }) : good(u, i));
  const r = await syncEarnings(true);
  assert.equal(r.problems.length, 1); assert.match(r.problems[0], /^Shopify affiliate: .*refused/);
  for (const k of ['IMPACT_ACCOUNT_SID', 'IMPACT_AUTH_TOKEN', 'SHOPIFY_PARTNER_ID', 'SHOPIFY_PARTNER_TOKEN']) delete process.env[k];
});

test('one total in pounds: a rate you typed wins, the others come from the free list once a day, and a bad day keeps the old ones', async () => {
  await sql`insert into payments (kind, amount, currency, source) values ('other', 100, 'USD', 'website_custom'), ('other', 10, 'EUR', 'website_custom'), ('other', 1000, 'EGP', 'website_custom')`;
  answer = (u) => (u.includes('currency-api') ? Response.json({ date: '2026-12-21', egp: { usd: 0.02, eur: 0.016, usdt: 0.02, btc: 4e-7, xxx: 'bad' } }) : null);
  await saveSetting('finance', { rates: { USD: 60 } });
  const f = await rates(true); // the Refresh button
  assert.deepEqual([f.rates.USD, f.rates.EUR, f.date, f.own], [60, 62.5, '2026-12-21', ['USD']]);
  assert.equal((await profit('all')).total!.revenue, 1000 + 6000 + 625);
  const n = asked.length; await rates(); assert.equal(asked.length, n); // once a day is enough
  await sql`update settings set value = value || '{"at":"2020-01-01T00:00:00Z"}' where key = 'fx'`;
  answer = () => null;
  assert.equal((await rates()).rates.EUR, 62.5);
  assert.deepEqual([asked.length > n, 'XXX' in (await rates()).rates], [true, false]);
});

test('the assistant records where a payment came from', async () => {
  const id = await client('Delta');
  assert.equal((await runTool('log_payment', { lead: id, amount: 250, kind: 'other', source: 'consultation' }, owner)).ok, true);
  assert.match(String((await runTool('log_payment', { lead: id, amount: 250, source: 'gift' }, owner)).result), /source/i);
  assert.deepEqual(plain((await bySource(all)).rows), ['consultation 250 EGP']);
});
