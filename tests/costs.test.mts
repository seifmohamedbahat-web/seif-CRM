// What a project really earned, and the subscriptions that renew by themselves. Real SQL on an in-memory database (port 54422).
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
const url = 'postgres://postgres:postgres@127.0.0.1:54422/postgres';
Object.assign(process.env, { DATABASE_URL: url, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'x'.repeat(40) });
const db = await PGlite.create(); await db.exec('create schema crm; set search_path to crm;');
const server = new PGLiteSocketServer({ db, port: 54422, host: '127.0.0.1' }); await server.start();
globalThis.fetch = (async () => { throw new Error('no internet in this test'); }) as typeof fetch;
const { sql } = await import('../src/lib/db'); await (await import('../src/lib/apply-schema')).applySchema(sql, url);
const { projectProfits, projectOf, saveSubscription, renewSubscriptions, remindSubscriptions, renewsWithin, monthlyCost } = await import('../src/lib/costs'), { saveDeal } = await import('../src/lib/deals'), { saveSetting } = await import('../src/lib/settings');
after(async () => { await sql.end({ timeout: 1 }); await server.stop(); await db.close(); });
beforeEach(async () => { await sql`truncate expenses, payments, client_projects, subscriptions, notifications, settings cascade`; await saveSetting('finance', { rates: { USD: 50 } }); });
const ALL = { from: null, to: null }, spend = (project: string | null, amount: number, o: object = {}) => sql`insert into expenses ${sql({ title: 'Theme', amount, project_id: project, direct: !!project, ...o })}`;

test('a project shows its price, what came in, what it cost and what is left for you', async () => {
  const a = await saveDeal({ name: 'Nile store', price: 20000, kind: 'shopify', status: 'in_progress' }); await saveDeal({ name: 'Only an offer', price: 9000 });
  await sql`insert into payments (project_id, kind, amount, source) values (${a}, 'deposit', 10000, 'website_shopify')`; await spend(a, 3000); await spend(a, 20, { currency: 'USD' }); await spend(null, 700);
  const l = await projectProfits(ALL); assert.equal(l.length, 1, 'an offer is not a project yet');
  const { name, price, paid, cost, final, soFar } = l[0]; assert.deepEqual({ name, price, paid, cost, final, soFar }, { name: 'Nile store', price: 20000, paid: 10000, cost: 4000, final: 16000, soFar: 6000 });
});
test('the dates count for the costs, and a project without a price has no final profit', async () => {
  const a = await saveDeal({ name: 'Old', status: 'in_progress' }); await spend(a, 100, { spent_at: new Date('2026-01-05T12:00:00Z') }); await spend(a, 50, { spent_at: new Date('2026-02-05T12:00:00Z') });
  const [p] = await projectProfits({ from: '2026-02-01', to: '2026-02-28' }); assert.equal(p.cost, 50); assert.equal(p.allCost, 150); assert.equal(p.final, null);
});
test('a project that is not a deal yet is written down with its price from the expense', async () => {
  const id = await projectOf({ project: 'new', name: 'Friend site', price: 8000, currency: 'EGP', kind: 'custom' }); const [d] = await sql`select name, price::int price, status, kind from client_projects where id = ${id}`;
  assert.deepEqual({ ...d }, { name: 'Friend site', price: 8000, status: 'in_progress', kind: 'custom' }); assert.equal(await projectOf({ project: '' }), null);
  await projectOf({ project: id!, price: 9500 }); assert.equal((await sql`select price::int p from client_projects where id = ${id}`)[0].p, 9500, 'the price you closed it at can be corrected in the same place'); await assert.rejects(projectOf({ project: 'new' }), /name/i);
});
const sub = (o: object = {}) => saveSubscription({ title: 'Vercel', amount: 20, currency: 'USD', every: 'month', next: '2027-01-31', ...o });
test('a subscription is remembered seven days before, once for each time it renews', async () => {
  await sub(); assert.equal(await remindSubscriptions('2027-01-23'), 0); assert.equal(await remindSubscriptions('2027-01-24'), 1); assert.equal(await remindSubscriptions('2027-01-25'), 0);
  const [n] = await sql`select title, body from notifications`; assert.match(n.title, /Vercel.*31 Jan/); assert.match(n.body, /20.*USD|\$20/);
  await renewSubscriptions('2027-01-31'); assert.equal(await remindSubscriptions('2027-02-21'), 1, 'again before the next one');
});
test('on its day it becomes an expense, and the next date keeps the day of the month', async () => {
  await sub(); assert.equal(await renewSubscriptions('2027-01-30'), 0); assert.equal(await renewSubscriptions('2027-01-31'), 1); assert.equal(await renewSubscriptions('2027-01-31'), 0, 'not twice');
  const next = async () => (await sql`select to_char(next_on, 'YYYY-MM-DD') d from subscriptions`)[0].d; assert.equal(await next(), '2027-02-28'); await renewSubscriptions('2027-02-28'); assert.equal(await next(), '2027-03-31');
  const e = await sql`select title, currency, amount::int a, to_char(spent_at, 'YYYY-MM-DD') d, direct from expenses order by spent_at`; assert.deepEqual(e.map((x) => ({ ...x })), [{ title: 'Vercel', currency: 'USD', a: 20, d: '2027-01-31', direct: false }, { title: 'Vercel', currency: 'USD', a: 20, d: '2027-02-28', direct: false }]);
});
test('a laptop that was off for two months writes both down, and a stopped one nothing', async () => {
  await sub(); assert.equal(await renewSubscriptions('2027-03-05'), 2); await sql`update subscriptions set active = false`; assert.equal(await renewSubscriptions('2027-09-01'), 0); assert.equal(await remindSubscriptions('2027-03-25'), 0);
});
test('the weekly report hears what renews in the next seven days, also without any project', async () => {
  await sub(); await sub({ title: 'Domain', every: 'year', amount: 600, currency: 'EGP', next: '2027-06-01' });
  assert.deepEqual((await renewsWithin(7, '2027-01-26')).map((x) => [x.title, x.days]), [['Vercel', 5]]); assert.equal(await monthlyCost(), 20 * 50 + 50);
  await assert.rejects(sub({ next: '31 Jan' }), /date/i); await assert.rejects(sub({ amount: 0 }), /amount/i); await assert.rejects(sub({ every: 'week' as never }), /month/i);
});
