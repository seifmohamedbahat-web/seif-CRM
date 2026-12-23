// The saved reports and the phone that rings by itself. Bland and the AI are played here: nobody is ever called. The database is real and in memory (port 54424).
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { bodyOf } from './unpack';
const url = 'postgres://postgres:postgres@127.0.0.1:54424/postgres';
Object.assign(process.env, { DATABASE_URL: url, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'x'.repeat(40), GEMINI_API_KEY: 'k' });
const db = await PGlite.create(); await db.exec('create schema crm; set search_path to crm;');
const server = new PGLiteSocketServer({ db, port: 54424, host: '127.0.0.1' }); await server.start();
const { sql } = await import('../src/lib/db'); await (await import('../src/lib/apply-schema')).applySchema(sql, url);
const { weekOf, monthOf, weeksIn, writeReport, writeDue, spokenReport, reportsOf } = await import('../src/lib/reports'), { dueCalls, ring, cairoAt } = await import('../src/lib/phone-calls'), { DEFAULTS } = await import('../src/lib/settings');
after(async () => { await sql.end({ timeout: 1 }); await server.stop(); await db.close(); });

let sent: any[] = [], outcome: Record<string, unknown> = {}, refuse = '', ai: unknown = null;
globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input), j = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  if (u.includes('api.bland.ai')) { if (init?.method === 'POST') { if (refuse) return j({ status: 'error', message: refuse }, 400); sent.push(JSON.parse(bodyOf(init))); return j({ status: 'success', call_id: `c${sent.length}` }); } return j({ call_id: 'c', ...outcome }); }
  if (u.includes('generativelanguage')) return ai ? j({ choices: [{ message: { content: JSON.stringify(ai) } }] }) : j({}, 500);
  return j({});
}) as typeof fetch;
const at = (day: string, t: string) => cairoAt(day, t), plus = (d: Date, min: number) => new Date(d.getTime() + min * 6e4), rows = () => sql`select kind, attempt, state from phone_calls order by id`, bells = async () => (await sql`select title from notifications where title like 'Seifo is calling%'`).length;
beforeEach(async () => { sent = []; outcome = {}; refuse = ''; ai = { report: 'التقرير', plan: ['كلم منى'], spoken: 'الأسبوع كان كويس' }; process.env.BLAND_API_KEY = 'org_test'; await sql`truncate reports, phone_calls, notifications, subscriptions, settings cascade`; });

test('a week goes from Friday to Thursday and carries the number of its Thursday in the month', () => {
  assert.deepEqual(weekOf('2026-12-24'), { from: '2026-12-18', to: '2026-12-24', n: 4, month: '2026-12' }); assert.equal(weekOf('2026-12-25').to, '2026-12-31'); assert.deepEqual([weekOf('2027-01-01').n, weekOf('2027-01-01').month], [1, '2027-01']);
  assert.deepEqual(weeksIn('2026-12').map((w) => w.n), [1, 2, 3, 4, 5]); assert.deepEqual(monthOf('2027-02-10'), { from: '2027-02-01', to: '2027-02-28', n: 2, month: '2027-02' });
});
test('a clock time in Cairo is right in winter and in summer', () => { assert.equal(at('2026-12-24', '23:00').toISOString(), '2026-12-24T21:00:00.000Z'); assert.equal(at('2027-07-01', '08:00').toISOString(), '2027-07-01T05:00:00.000Z'); });
test('the weekly report is written once, for the right week, and saved with its plan', async () => {
  await writeDue(at('2026-12-24', '22:35')); await writeDue(at('2026-12-24', '22:50'));
  const w = await reportsOf('weekly'); assert.deepEqual(w.map((r) => [r.from, r.to, r.plan]), [['2026-12-18', '2026-12-24', ['كلم منى']]]);
});
test('on the first day of a month the month before it is written', async () => { await writeDue(at('2027-01-01', '09:00')); assert.deepEqual((await reportsOf('monthly')).map((r) => [r.from, r.to]), [['2026-12-01', '2026-12-31']]); });
test('a subscription that renews is said in the call, also when the AI forgot it, and a report comes also without an AI', async () => {
  await sql`insert into subscriptions (title, amount, currency, every, day, next_on) values ('Figma', 15, 'USD', 'month', 1, (now() at time zone 'Africa/Cairo')::date + 5)`;
  assert.match((await writeReport('weekly')).spoken, /Figma/); ai = null; const r = await writeReport('weekly'); assert.match(r.report, /Figma/); assert.ok(r.plan.length); assert.match((await spokenReport('weekly'))!, /Figma/); assert.equal((await reportsOf('weekly')).length, 1, 'the same week is written over');
});
test('what is due: every day at 8, Thursday at 23, the first at 22', () => {
  const c = DEFAULTS.calls, kinds = (d: string, t: string) => dueCalls(at(d, t), c).map((x) => x.kind);
  assert.deepEqual(kinds('2026-12-23', '07:45'), ['daily']); assert.deepEqual(kinds('2026-12-23', '07:00'), []); assert.deepEqual(kinds('2026-12-23', '23:05'), []); assert.deepEqual(kinds('2026-12-24', '23:05'), ['weekly']); assert.deepEqual(kinds('2027-01-01', '22:10'), ['daily', 'monthly']);
});
test('the phone rings at exactly 8 and only once, however often it is looked at', async () => {
  const t = at('2026-12-23', '07:40'); await ring(t); await ring(plus(t, 15)); await ring(plus(t, 30));
  assert.equal(sent.length, 1); assert.equal(sent[0].start_time, '2026-12-23 06:00:00 +00:00'); assert.equal(sent[0].phone_number, DEFAULTS.brand.phone); assert.ok(sent[0].max_duration <= 5); assert.equal(sent[0].record, true, 'the owner asked for recordings of his own calls'); assert.equal(await bells(), 0);
});
test('nobody answered: it tries again later, never after 23:00; answered: it stops', async () => {
  const t = at('2026-12-23', '08:00'); await ring(t); outcome = { completed: true, status: 'no-answer', price: 0.015 }; await ring(plus(t, 20)); assert.equal(sent.length, 1, 'not at once');
  await ring(plus(t, 62)); assert.equal(sent.length, 2); outcome = { completed: true, status: 'completed', answered_by: 'human', price: 0.3 }; await ring(plus(t, 80)); await ring(plus(t, 300)); assert.equal(sent.length, 2);
  assert.deepEqual((await rows()).map((r) => r.state), ['missed', 'answered']);
});
test('an answered call keeps its recording and its words, also when Bland has them later', async () => {
  const t = at('2026-12-23', '08:00'); await ring(t); outcome = { completed: true, status: 'completed', answered_by: 'human', price: 0.3, corrected_duration: '64', concatenated_transcript: 'user: ألو', summary: 'Short call' }; await ring(plus(t, 16));
  let [c] = await sql`select seconds, transcript, summary, recording_url from phone_calls`; assert.deepEqual([c.seconds, c.transcript, c.summary, c.recording_url], [64, 'user: ألو', 'Short call', null]);
  outcome = { ...outcome, recording_url: 'https://server.bland.ai/r.mp3' }; await ring(plus(t, 32)); [c] = await sql`select recording_url from phone_calls`; assert.equal(c.recording_url, 'https://server.bland.ai/r.mp3');
});
test('a voicemail is not an answer', async () => { const t = at('2026-12-24', '23:00'); await ring(t); outcome = { completed: true, status: 'completed', answered_by: 'voicemail' }; await ring(plus(t, 16)); assert.ok(sent.length >= 2); assert.ok(sent.every((s) => s.start_time < '2026-12-24 22:00')); });
test('without a key, or when Bland refuses, the free ring comes at the same time, once', async () => {
  delete process.env.BLAND_API_KEY; const t = at('2026-12-23', '07:45'); await ring(t); assert.equal(await bells(), 0, 'not before its time'); await ring(plus(t, 16)); await ring(plus(t, 31)); assert.equal(await bells(), 1);
  process.env.BLAND_API_KEY = 'org_test'; refuse = 'International calls need a completed purchase'; await sql`truncate phone_calls, notifications cascade`; await ring(t); await ring(plus(t, 16)); await ring(plus(t, 31)); assert.equal(await bells(), 1);
  assert.match((await sql`select error from phone_calls where state = 'refused'`)[0].error, /purchase/); assert.equal((await rows()).filter((r) => r.state === 'refused').length, 1);
});
test('it stops calling when the month has cost what the owner allowed', async () => { await sql`insert into phone_calls (kind, period, attempt, state, price, starts_at) values ('daily', '2026-12-02', 1, 'answered', 10.5, '2026-12-02T06:00Z')`; await ring(at('2026-12-23', '08:01')); assert.equal(sent.length, 0); assert.equal(await bells(), 1); });
test('switched off means no call and no ring', async () => { await sql`insert into settings (key, value) values ('calls', ${sql.json({ ...DEFAULTS.calls, daily: { on: false, at: '08:00' } })})`; await ring(at('2026-12-23', '08:01')); assert.equal(sent.length, 0); assert.equal(await bells(), 0); });
test('the AI gets words, not the names of columns, so a report never says "followups_late"', async () => {
  let asked = ''; const real = globalThis.fetch; globalThis.fetch = (async (i: unknown, init?: RequestInit) => { if (String(i).includes('generativelanguage')) asked = bodyOf(init); return real(i as string, init); }) as typeof fetch;
  try { await writeReport('weekly'); } finally { globalThis.fetch = real; } assert.ok(asked.includes('follow-ups that are late')); assert.ok(!/followups_late|money_in_egp|meetings_held/.test(asked));
});
