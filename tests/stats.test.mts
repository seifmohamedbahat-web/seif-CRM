// The numbers of the CRM: who answered, who paid, and how that changed. Private database.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54388;
Object.assign(process.env, { DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'x'.repeat(40), APP_URL: 'http://localhost:3000' });
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const S = await import('../src/lib/stats');
const { rangeOf } = await import('../src/lib/range');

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
beforeEach(async () => { await sql`truncate companies, contacts, demos, messages, payments, meetings, client_projects, expenses, payment_requests, followups, proposals, posts, social_posts, social_stats, agent_runs, activity_log, suppression, settings, earnings cascade`; });

const ago = (d: number, h = 0) => new Date(Date.now() - d * 864e5 - h * 36e5);
const lead = async (o: { name: string; industry?: string; city?: string; client?: boolean; source?: string }) => (await sql`insert into companies (name, industry, city, is_client, source, created_at) values (${o.name}, ${o.industry ?? null}, ${o.city ?? null}, ${!!o.client}, ${o.source ?? 'manual'}, ${ago(40)}) returning id`)[0].id as string;
const send = (c: string, d: number, step = 0, subject = 'Hi', channel = 'email') => sql`insert into messages (company_id, channel, direction, step, subject, body, status, sent_at, created_at) values (${c}, ${channel}, 'out', ${step}, ${subject}, 'x', 'sent', ${ago(d)}, ${ago(d)})`;
const reply = (c: string, d: number, cls = 'interested', h = 0) => sql`insert into messages (company_id, channel, direction, body, status, reply_class, created_at) values (${c}, 'email', 'in', 'y', 'received', ${cls}, ${ago(d, h)})`;

test('conversion follows the leads you first wrote to in the period, to the end', async () => {
  const [a, b, c, d, old] = [await lead({ name: 'A', industry: 'Dentist', city: 'Alexandria', client: true }), await lead({ name: 'B', industry: 'Dentist', city: 'Cairo' }), await lead({ name: 'C', industry: 'Gym', city: 'Cairo' }), await lead({ name: 'D' }), await lead({ name: 'Old', industry: 'Gym' })];
  await send(a, 10); await send(b, 9); await send(b, 6, 1); await send(c, 8, 0, 'Other subject'); await send(d, 7, 0, 'Hi', 'instagram'); await send(old, 60);
  await sql`insert into demos (company_id, slug, views, first_viewed_at, last_viewed_at) values (${a}, 'a', 3, ${ago(9)}, ${ago(9)}), (${b}, 'b', 1, ${ago(12)}, ${ago(12)})`; // B opened it before anything was sent: that was you
  await reply(a, 9, 'interested', 12); await reply(b, 5, 'not_interested'); await reply(old, 5);
  await sql`insert into meetings (company_id, title, starts_at, created_at) values (${a}, 'Call', ${ago(5)}, ${ago(8)})`;
  await sql`insert into payments (company_id, amount, currency, paid_at) values (${a}, 5000, 'EGP', ${ago(2)})`;
  const rows = await S.cohort(rangeOf({ range: '30' })), t = S.conversion(rows);
  assert.deepEqual([t.contacted, t.opened, t.replied, t.interested, t.meetings, t.clients], [4, 1, 2, 1, 1, 1]);
  assert.deepEqual([t.openRate, t.replyRate, t.interestedRate, t.meetingRate, t.clientRate], [25, 50, 25, 25, 25]);
  assert.deepEqual(t.paid, [{ currency: 'EGP', total: 5000 }]);
  assert.equal(t.replyHours, 54); // A answered after 12 hours, B after 96: the middle of the two
  assert.deepEqual(S.splitBy(rows, (r) => r.industry).map((x) => [x.name, x.contacted, x.replied, x.replyRate]), [['Dentist', 2, 2, 100], ['Gym', 1, 0, 0], ['Not set', 1, 0, 0]]);
  assert.deepEqual(S.splitBy(rows, (r) => r.channel).map((x) => [x.name, x.contacted]), [['email', 3], ['instagram', 1]]);
  assert.deepEqual(S.bySteps(rows).map((x) => [x.step, x.sent, x.replies, x.rate]), [[0, 4, 1, 25], [1, 1, 1, 100]]);
});

test('money: per source and point in time, in pounds, with what could not be converted named', async () => {
  const a = await lead({ name: 'Nile', client: true });
  await sql`insert into settings (key, value) values ('finance', ${sql.json({ rates: { USD: 50 } })})`;
  await sql`insert into payments (company_id, amount, currency, source, paid_at, method) values (${a}, 1000, 'EGP', 'website_custom', ${ago(1)}, 'InstaPay'), (${a}, 100, 'USD', 'consultation', ${ago(3)}, 'Cal.com'), (null, 7, 'BTC', 'other', ${ago(3)}, null), (${a}, 2000, 'EGP', 'website_custom', ${ago(40)}, 'InstaPay')`;
  await sql`insert into expenses (title, category, amount, currency, spent_at) values ('Domain', 'domains', 500, 'EGP', ${ago(2)})`;
  const m = await S.moneyStats(rangeOf({ range: '30' }));
  assert.equal(m.total, 6000); assert.equal(m.before, 2000); assert.deepEqual(m.missing, ['BTC']);
  assert.deepEqual(m.sources.map((s) => [s.source, s.total, s.before, s.share]), [['consultation', 5000, 0, 83], ['website_custom', 1000, 2000, 17]]);
  assert.equal(m.points.length, 30); assert.equal(m.points.reduce((n, p) => n + (p.values.consultation ?? 0), 0), 5000);
  assert.deepEqual(m.clients.map((c) => [c.name, c.total]), [['Nile', 6000]]); assert.deepEqual(m.methods.map((x) => [x.name, x.total]), [['Cal.com', 5000], ['InstaPay', 1000]]);
  assert.equal(m.spent, 500); assert.equal(m.profit, 5500); assert.equal(m.margin, 92);
});

test('deals: open value, what is left to collect, win rate, late ones', async () => {
  const c = await lead({ name: 'X' });
  const add = async (status: string, price: number, o: { due?: number; closed?: number; made?: number; delivered?: number } = {}) => (await sql`insert into client_projects (company_id, name, status, price, currency, due_at, closed_at, delivered_at, created_at) values (${c}, 'Site', ${status}, ${price}, 'EGP', ${o.due === undefined ? null : ago(o.due)}, ${o.closed === undefined ? null : ago(o.closed)}, ${o.delivered === undefined ? null : ago(o.delivered)}, ${ago(o.made ?? 10)}) returning id`)[0].id;
  await add('offer', 4000); const p = await add('in_progress', 10000, { due: 1 }); await add('delivered', 6000, { made: 12, delivered: 2 }); await add('lost', 5000, { closed: 1 }); await add('delivered', 9000, { made: 90, delivered: 70 });
  await sql`insert into payments (company_id, project_id, amount, currency) values (${c}, ${p}, 3000, 'EGP')`;
  const d = await S.dealStats(rangeOf({ range: '30' }));
  assert.deepEqual([d.offers, d.active, d.won, d.lost, d.winRate, d.late], [1, 1, 2, 1, 67, 1]);
  assert.deepEqual([d.offered, d.left, d.average], [[{ currency: 'EGP', total: 4000 }], [{ currency: 'EGP', total: 22000 }], [{ currency: 'EGP', total: 8000 }]]); // 7,000 of the running one, and the two that were never paid
  assert.equal(d.days, 10);
});

test('leads, meetings, follow-ups, proposals, content and agents each have their own numbers', async () => {
  const r = rangeOf({ range: '30' }), a = await lead({ name: 'A', source: 'instagram' });
  await sql`update companies set created_at = ${ago(2)} where id = ${a}`; await sql`insert into contacts (company_id, email) values (${a}, 'a@example.test')`;
  await lead({ name: 'Older' });
  const l = await S.leadStats(r); assert.deepEqual([l.added, l.withEmail, l.sources], [1, 100, [{ name: 'instagram', value: 1 }]]);
  await sql`insert into meetings (title, starts_at, ends_at, attended, cancelled) values ('a', ${ago(3)}, ${ago(3, -1)}, true, false), ('b', ${ago(2)}, ${ago(2, -1)}, false, false), ('c', ${ago(1)}, null, null, true), ('d', now() + interval '2 days', null, null, false)`;
  const m = await S.meetingStats(r); assert.deepEqual([m.booked, m.held, m.noShow, m.cancelled, m.showRate], [3, 1, 1, 1, 50]); assert.equal(await S.meetingsAhead(), 1);
  await sql`insert into followups (title, due_at, done_at) values ('x', ${ago(3)}, ${ago(4)}), ('y', ${ago(3)}, ${ago(1)}), ('z', ${ago(1)}, null)`;
  const f = await S.followupStats(r); assert.deepEqual([f.due, f.done, f.late, f.onTime], [3, 2, 1, 33]);
  await sql`insert into proposals (job_text, platform, status, created_at) values ('j', 'upwork', 'won', ${ago(1)}), ('j', 'upwork', 'sent', ${ago(1)}), ('j', 'fiverr', 'draft', ${ago(1)}), ('j', 'upwork', 'replied', ${ago(1)})`;
  const p = await S.proposalStats(r); assert.deepEqual([p.written, p.sent, p.replied, p.won, p.winRate], [4, 3, 2, 1, 33]);
  await sql`insert into social_posts (platform, external_id, title, posted_at, views, likes, comments, shares, saves) values ('youtube', '1', 'Video', ${ago(2)}, 1000, 40, 5, 5, 0), ('youtube', '2', 'Old', ${ago(90)}, 9000, 1, 0, 0, 0)`;
  await sql`insert into social_stats (platform, date, followers) values ('youtube', ${ago(20)}, 100), ('youtube', ${ago(1)}, 130)`;
  const c = await S.contentStats(r); assert.deepEqual([c.posts, c.views, c.engagement], [1, 1000, 5]); assert.deepEqual(c.followers.map((x) => [x.platform, x.now, x.grew]), [['youtube', 130, 30]]);
  await sql`insert into agent_runs (agent, status, started_at, finished_at) values ('research', 'succeeded', ${ago(1)}, ${new Date(ago(1).getTime() + 60_000)}), ('research', 'failed', ${ago(1)}, ${ago(1)})`;
  await sql`insert into activity_log (actor_type, actor, action) values ('agent', 'Writer', 'wrote'), ('agent', 'Writer', 'wrote'), ('user', 'Seif', 'clicked')`;
  const g = await S.agentStats(r); assert.deepEqual(g.runs.map((x) => [x.agent, x.runs, x.failed]), [['research', 2, 1]]); assert.deepEqual(g.actions, [{ name: 'Writer', value: 2 }]);
});

test('what stands out is said in words, and never from a handful of leads', async () => {
  for (let i = 0; i < 6; i++) { const a = await lead({ name: `D${i}`, industry: 'Dentist' }); await send(a, 9); if (i < 3) await reply(a, 8); }
  for (let i = 0; i < 8; i++) { const a = await lead({ name: `G${i}`, industry: 'Gym' }); await send(a, 9); if (i < 1) await reply(a, 8); }
  const one = await lead({ name: 'Lucky', industry: 'Florist' }); await send(one, 9); await reply(one, 8); // 100%, but of one
  const rows = await S.cohort(rangeOf({ range: '30' })), said = S.standsOut({ rows, deals: { late: 2 }, followups: { late: 1 }, unmarked: 3 });
  assert.ok(said.some((x) => /Dentist/.test(x.text) && /50%/.test(x.text) && /3 of 6/.test(x.text)), JSON.stringify(said));
  assert.ok(!said.some((x) => /Florist/.test(x.text)));
  assert.ok(said.some((x) => /2 sites are late/.test(x.text) && x.href === '/projects')); assert.ok(said.some((x) => /1 follow-up is late/.test(x.text))); assert.ok(said.some((x) => /3 calls/.test(x.text)));
  assert.deepEqual(S.standsOut({ rows: [] }), []);
});
