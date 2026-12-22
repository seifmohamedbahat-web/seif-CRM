// Notes of meetings: from Fathom's note taker and from the recorder of the CRM. Private database, a fake Fathom and a fake AI.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyOf } from './unpack';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54386;
for (const k of Object.keys(process.env)) if (/^(CAL|GEMINI|OPENROUTER|FATHOM|RESEND|SMTP)_/.test(k)) delete process.env[k];
Object.assign(process.env, { DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'x'.repeat(40), APP_URL: 'http://localhost:3000', FATHOM_API_KEY: 'fathom-test', GEMINI_API_KEY: 'gemini-test' });
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { wakeAll } = await import('../src/lib/llm');
const N = await import('../src/lib/meeting-notes');

let db: PGlite, server: PGLiteSocketServer;
let fathom: unknown[] = [], ai: (body: { messages?: { content: string }[]; contents?: unknown }) => unknown = () => null, refuse = 0;
const asked: { url: URL; headers: Headers; body: string }[] = [];
before(async () => {
  db = await PGlite.create();
  await db.exec('create schema crm; set search_path to crm;');
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 5 });
  await server.start();
  await applySchema(sql, process.env.DATABASE_URL!); await applySchema(sql, process.env.DATABASE_URL!);
  globalThis.fetch = (async (u: string, init: RequestInit = {}) => {
    const url = new URL(String(u)), body = bodyOf(init); asked.push({ url, headers: new Headers(init.headers), body });
    if (url.hostname === 'api.fathom.ai') return refuse ? new Response('no', { status: refuse }) : Response.json({ limit: 10, next_cursor: null, items: fathom });
    if (url.pathname.endsWith('/chat/completions')) { const a = ai(JSON.parse(body)); return a ? Response.json({ choices: [{ message: { content: JSON.stringify(a) } }] }) : new Response('down', { status: 500 }); }
    if (url.pathname.endsWith(':generateContent')) return Response.json({ candidates: [{ content: { parts: [{ text: ai(JSON.parse(body)) }] } }] });
    return new Response('no', { status: 404 });
  }) as typeof fetch;
});
after(async () => { await sql.end(); await server.stop(); await db.close(); });
beforeEach(async () => { asked.length = 0; fathom = []; refuse = 0; ai = () => null; wakeAll(); await sql`truncate companies, contacts, meetings, meeting_parts, followups, notifications, settings, activity_log cascade`; });

function cairoDay(after: number) { return new Date(Date.now() - 2 * 36e5 + after * 864e5).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }); }
const NOTES = { summary: 'العميل عايز موقع حجز لعيادته.', decisions: ['نبدأ بصفحة واحدة'], wants: ['حجز أونلاين'], money: '15,000 جنيه', steps: [{ title: 'ابعت العرض', who: 'me', due: cairoDay(2) }, { title: 'يبعت اللوجو', who: 'them', due: null }] };
const START = new Date(Date.now() - 2 * 36e5).toISOString(), at = (min: number) => new Date(Date.parse(START) + min * 60_000).toISOString();
const rec = (o: object = {}) => ({ recording_id: 77, title: 'Clinic call', meeting_title: 'Clinic call', url: 'https://fathom.video/calls/77', share_url: 'https://fathom.video/share/x', meeting_url: 'https://meet.google.com/abc-defg-hij?authuser=0', created_at: at(35), scheduled_start_time: START, recording_start_time: at(1), recording_end_time: at(31), transcript_language: 'ar',
  calendar_invitees: [{ name: 'Mona', email: 'Mona@Example.test', is_external: true }], transcript: [{ speaker: { display_name: 'Seif' }, text: 'أهلا يا منى', timestamp: '00:00:01' }, { speaker: { display_name: 'Mona' }, text: 'عايزة موقع للعيادة', timestamp: '00:00:05' }, { speaker: { display_name: 'Mona' }, text: 'وفيه حجز', timestamp: '00:00:08' }],
  default_summary: { template_name: 'general', markdown_formatted: '## Summary\nThe client wants a **booking** site.' }, action_items: [{ description: 'Send the offer' }], ...o });
const lead = async (name: string, email: string) => { const [c] = await sql`insert into companies (name) values (${name}) returning id`; await sql`insert into contacts (company_id, email, is_primary) values (${c.id}, ${email}, true)`; return c.id as string; };
const meeting = async (o: { link?: string | null; min?: number; company?: string | null; email?: string | null; title?: string }) => (await sql`insert into meetings (company_id, title, starts_at, ends_at, link, attendee_email, source) values (${o.company ?? null}, ${o.title ?? 'Call'}, ${at(o.min ?? 0)}, ${at((o.min ?? 0) + 30)}, ${o.link ?? null}, ${o.email ?? null}, 'google') returning id`)[0].id as string;
const all = () => sql`select id, title, company_id, recording_id, recording_url, transcript, ai_notes, attended, source from meetings order by starts_at`;

test('a recording finds its meeting by the link: notes in the language of the call, your tasks as follow-ups, one notification, only once', async () => {
  const c = await lead('Clinic', 'mona@example.test'), id = await meeting({ link: 'https://meet.google.com/abc-defg-hij', company: c });
  let told = ''; ai = (b) => { told = b.messages!.map((m) => m.content).join('\n'); return NOTES; }; fathom = [rec()];
  assert.equal((await N.syncNotes(true)).read, 1); assert.equal((await N.syncNotes(true)).read, 0);
  assert.equal(asked[0].headers.get('x-api-key'), 'fathom-test'); assert.equal(asked[0].url.searchParams.get('include_transcript'), 'true');
  assert.match(told, /Mona: عايزة موقع للعيادة وفيه حجز/);
  const day = (n: number) => `${new Date(`${cairoDay(n)}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })} ${cairoDay(n)}`; assert.ok(told.includes(day(0)) && told.includes(day(5)), 'it knows which day the meeting was, and which date the next Sunday has');
  const rows = await all(); assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].id, rows[0].recording_id, rows[0].attended, rows[0].recording_url], [id, 'fathom:77', true, 'https://fathom.video/calls/77']);
  assert.deepEqual(rows[0].ai_notes, NOTES);
  const f = await sql`select title, company_id, note, created_by, due_at > now() ahead from followups`;
  assert.deepEqual(f.map((x) => [x.title, x.company_id, x.ahead]), [['ابعت العرض', c, true]]);
  assert.equal((await sql`select to_char(due_at at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI') t from followups`)[0].t, `${cairoDay(2)} 10:00`); assert.match(f[0].note, /Clinic call|Call/);
  const n = await sql`select kind, title, href from notifications`; assert.equal(n.length, 1); assert.equal(n[0].kind, 'meeting'); assert.match(n[0].title, /Notes/);
});

test('a call that is not in the CRM becomes a meeting of the right lead, and a call of another week keeps its own', async () => {
  const c = await lead('Clinic', 'mona@example.test'), old = await meeting({ link: 'https://meet.google.com/abc-defg-hij', min: -7 * 24 * 60, company: c });
  ai = () => NOTES; fathom = [rec()]; await N.syncNotes(true);
  const rows = await all(); assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.recording_id), [null, 'fathom:77']); assert.equal(rows[0].id, old);
  assert.deepEqual([rows[1].company_id, rows[1].title, rows[1].source], [c, 'Clinic call', 'fathom']);
});

test('while the AI is away the summary of Fathom is kept, and the notes can be written again later', async () => {
  const id = await meeting({ link: 'https://meet.google.com/abc-defg-hij' }); fathom = [rec()]; await N.syncNotes(true);
  const [m] = await all(); assert.equal(m.ai_notes.summary, 'The client wants a booking site.'); assert.deepEqual(m.ai_notes.steps.map((s: { title: string }) => s.title), ['Send the offer']);
  ai = () => NOTES; wakeAll(); await N.writeNotes(id); assert.equal((await all())[0].ai_notes.summary, NOTES.summary);
});

test('the recorder of the CRM: pieces arrive in any order and become one text with notes', async () => {
  const c = await lead('Gym', 'gym@example.test'), id = await meeting({ company: c, title: 'Gym call' });
  const said: Record<string, string> = { one: 'Seif: ازيك', two: 'Client: عايز موقع' };
  ai = (b) => (b.contents ? said[Buffer.from((b.contents as { parts: { inlineData?: { data: string } }[] }[])[0].parts[0].inlineData!.data, 'base64').toString()] : NOTES);
  await N.addPart(id, 1, Buffer.from('two'), 'audio/webm'); await N.addPart(id, 0, Buffer.from('one'), 'audio/webm');
  await N.finishRecording(id);
  const [m] = await all(); assert.equal(m.transcript, 'Seif: ازيك\nClient: عايز موقع'); assert.equal(m.ai_notes.summary, NOTES.summary); assert.equal(m.attended, true);
  assert.equal((await sql`select 1 from meeting_parts`).length, 0); assert.equal((await sql`select 1 from followups`).length, 1);
  await assert.rejects(N.finishRecording(await meeting({ title: 'Silent' })), /Nothing was heard/);
});

test('a day that nobody said, or that makes no sense, is no day: then the follow-up is for tomorrow, and never for a time that is over', async () => {
  const c = await lead('Clinic', 'mona@example.test'); await meeting({ link: 'https://meet.google.com/abc-defg-hij', company: c });
  ai = () => ({ ...NOTES, steps: [...['Sunday', '2026-02-31', cairoDay(-9), cairoDay(900), 5].map((due) => ({ title: String(due), who: 'me', due })), { title: 'today', who: 'me', due: cairoDay(0) }] }); fathom = [rec()]; await N.syncNotes(true);
  assert.deepEqual((await all())[0].ai_notes.steps.map((s: { due: string | null }) => s.due), [null, null, null, null, null, cairoDay(0)]);
  const f = await sql`select title, due_at > now() ahead, due_at < now() + interval '50 hours' soon from followups`; assert.ok(f.length === 6 && f.every((x) => x.ahead && x.soon));
});

test('a refused key is said in plain words', async () => { refuse = 401; await assert.rejects(N.syncNotes(true), /Fathom does not accept the key/); });

test('a recording that Fathom is still working on is read later, not saved empty', async () => {
  ai = () => NOTES; fathom = [rec({ transcript: null, default_summary: null, action_items: null })];
  assert.equal((await N.syncNotes(true)).read, 0); assert.equal((await all()).length, 0);
  fathom = [rec()]; assert.equal((await N.syncNotes(true)).read, 1);
});
