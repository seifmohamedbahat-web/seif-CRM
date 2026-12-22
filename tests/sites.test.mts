// Websites are of two kinds, Shopify and coded by hand. Their money is counted apart, and a payment follows its deal.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54420;
Object.assign(process.env, { DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'x'.repeat(40), APP_URL: 'http://localhost:3000' });
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { saveDeal, dealsFor } = await import('../src/lib/deals');
const { recordPayment } = await import('../src/lib/income');
const { dealStats, moneyStats } = await import('../src/lib/stats');
const { rangeOf } = await import('../src/lib/range');
const { runTool } = await import('../src/lib/agents/tools');
const { MONEY_FROM } = await import('../src/lib/payments');
const { MONEY_SERIES } = await import('../src/lib/palette');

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
beforeEach(async () => { await sql`truncate companies, payments, payment_requests, client_projects, activity_log, notifications cascade`; });
const lead = async (name: string) => (await sql`insert into companies (name) values (${name}) returning id`)[0].id as string;
const sources = async () => (await sql`select source, project_id is not null linked from payments order by paid_at`).map((r) => [r.source, r.linked]);
const pay = (companyId: string, source?: string, projectId?: string) => recordPayment({ companyId, projectId, source: source as never, kind: 'deposit', amount: 1000, currency: 'EGP', by: 'T' });

test('both kinds have their own name and colour', () => {
  assert.equal(MONEY_FROM.website_shopify, 'Shopify websites'); assert.equal(MONEY_FROM.website_custom, 'Custom coded websites');
  assert.ok(!('website' in MONEY_FROM));
  assert.equal(new Set(MONEY_SERIES.map((s) => s.color)).size, MONEY_SERIES.length);
});

test('a payment follows the kind of its deal, also when the kind changes later', async () => {
  const c = await lead('Nile'), deal = await saveDeal({ companyId: c, name: 'Store', price: 20000, kind: 'shopify' });
  await pay(c);
  assert.deepEqual(await sources(), [['website_shopify', true]]);
  assert.equal((await dealsFor(c))[0].kind, 'shopify');
  await sql`insert into payment_requests (token, company_id, project_id, title, amount, source) values ('t', ${c}, ${deal}, 'Rest', 5, 'website_shopify')`;
  await saveDeal({ id: deal, kind: 'custom' });
  assert.deepEqual(await sources(), [['website_custom', true]]);
  assert.equal((await sql`select source from payment_requests`)[0].source, 'website_custom');
  await saveDeal({ id: deal, price: 21000 });
  assert.equal((await dealsFor(c))[0].kind, 'custom', 'a change of the price leaves the kind alone');
  await assert.rejects(saveDeal({ id: deal, kind: 'wix' as never }), /kind/i);
});

test('a kind that was chosen on purpose is kept', async () => {
  const c = await lead('Delta');
  await pay(c, 'website_shopify');
  const custom = await saveDeal({ companyId: c, name: 'Site', price: 9000, kind: 'custom' });
  await pay(c, 'website_shopify'); // not the money of the custom site
  await pay(c, 'website_custom');
  await pay(c, 'website_shopify', custom); // the deal was named, so the deal decides
  assert.deepEqual((await sources()).map(String).sort(), ['website_custom,true', 'website_custom,true', 'website_shopify,false', 'website_shopify,false']);
});

test('deals and money are counted for each kind', async () => {
  const a = await lead('A'), b = await lead('B');
  await saveDeal({ companyId: a, name: 'Store', price: 20000, status: 'in_progress', kind: 'shopify' }); await saveDeal({ companyId: b, name: 'Site', price: 8000, status: 'in_progress', kind: 'custom' });
  await pay(a); await pay(b); await pay(b);
  const r = rangeOf({ range: '30' }), s = await dealStats(r, 'shopify'), c = await dealStats(r, 'custom'), m = await moneyStats(r);
  assert.deepEqual([s.won, s.left, c.won, c.left], [1, [{ currency: 'EGP', total: 19000 }], 1, [{ currency: 'EGP', total: 6000 }]]);
  assert.equal((await dealStats(r)).won, 2);
  assert.deepEqual(m.sources.map((x) => [x.source, x.total]), [['website_custom', 2000], ['website_shopify', 1000]]);
});

test('the agent writes the kind down', async () => {
  const owner = { id: '00000000-0000-0000-0000-000000000001', name: 'T', email: 't@example.test', role: 'owner' as const };
  await lead('Lotus');
  assert.equal((await runTool('save_deal', { lead: 'Lotus', price: 15000, kind: 'shopify' }, owner)).ok, true);
  assert.equal((await runTool('log_payment', { lead: 'Lotus', amount: 500 }, owner)).ok, true);
  assert.deepEqual(await sources(), [['website_shopify', true]]);
  assert.equal((await runTool('log_payment', { amount: 500 }, owner)).ok, false, 'a website payment needs its client');
});

test('what was saved before is sorted into the two kinds once', async () => {
  await sql.unsafe(`alter table payments drop constraint payments_source_check; alter table client_projects drop column kind;`);
  const a = await lead('Old store'), b = await lead('Old site');
  const [p] = await sql`insert into client_projects (company_id, name) values (${a}, 'Shopify store') returning id`; await sql`insert into client_projects (company_id, name, scope) values (${b}, 'Website', 'Five pages')`;
  await sql`insert into payments (company_id, project_id, amount, source) values (${a}, ${p.id}, 1, 'website'), (${a}, null, 2, 'website'), (${b}, null, 3, 'website'), (null, null, 4, 'website'), (null, null, 5, 'other')`;
  await applySchema(sql, process.env.DATABASE_URL!);
  assert.deepEqual((await sql`select source from payments order by amount`).map((r) => r.source), ['website_shopify', 'website_shopify', 'website_custom', 'website_custom', 'other']);
  await saveDeal({ id: p.id, kind: 'custom' });
  await applySchema(sql, process.env.DATABASE_URL!);
  assert.equal((await dealsFor(a))[0].kind, 'custom', 'running it again does not undo what the owner chose');
  assert.match(readFileSync('src/app/(app)/finances/page.tsx', 'utf8'), /<Websites /);
});
