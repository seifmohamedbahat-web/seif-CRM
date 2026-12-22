// The cold email agent: who it writes from, when it stops, and what it never does twice. Private database, a fake Gmail, nothing leaves this computer.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyOf } from './unpack';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54398;
for (const k of Object.keys(process.env)) if (/^(ANTHROPIC|GEMINI|OPENAI|GROQ|OPENROUTER|LLM|SMTP|OUTREACH)_/.test(k)) delete process.env[k];
Object.assign(process.env, { DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'public', AUTH_SECRET: 'x'.repeat(40), APP_URL: 'http://localhost:3000', LLM_PROVIDER: 'template', RESEND_API_KEY: 'r', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' });
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { encrypt } = await import('../src/lib/crypto');
const { approveMessage, cannotSend, sendDueEmails, sendReplyNow } = await import('../src/lib/agents/outreach');
const { runStage } = await import('../src/lib/agents/pipeline');
const { exchangeCode, googleCheck, SCOPES } = await import('../src/lib/integrations/google');
const { checkCrmAddress, publicUrl } = await import('../src/lib/local');

const me = { type: 'user' as const, name: 'Test' };
let db: PGlite, server: PGLiteSocketServer;
let mail: string[] = [], urls: string[] = [];
/** What the fake Gmail holds, and how it answers a send. */
let inbox: { id: string; from: string; body: string; subject?: string; failed?: string }[] = [];
let onSend: (raw: string) => Response | undefined = () => undefined;

before(async () => {
  db = await PGlite.create();
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 5 });
  await server.start();
  await applySchema(sql, process.env.DATABASE_URL!);
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const u = decodeURIComponent(String(url)); urls.push(u);
    if (u.includes('oauth2.googleapis.com/token')) return Response.json({ access_token: 't' });
    if (u.endsWith('/messages/send')) {
      const raw = Buffer.from(JSON.parse(String(init.body)).raw, 'base64url').toString();
      const refused = onSend(raw); if (refused) return refused;
      mail.push(raw); return Response.json({ id: `g${mail.length}` });
    }
    const one = u.match(/\/messages\/(\w+)\?/);
    if (one) { const m = inbox.find((x) => x.id === one[1])!; return Response.json({ snippet: m.body, payload: { headers: [{ name: 'From', value: m.from }, { name: 'Subject', value: m.subject ?? 'Re: demo' }, ...(m.failed ? [{ name: 'X-Failed-Recipients', value: m.failed }] : [])], body: { data: Buffer.from(m.body).toString('base64url') } } }); }
    if (u.includes('/messages?')) return Response.json({ messages: inbox.filter((m) => u.includes(`from:${m.from}`)).map((m) => ({ id: m.id })) });
    return Response.json({ id: 'x' });
  }) as typeof fetch;
});
after(async () => { await sql.end(); await server.stop(); await db.close(); });
beforeEach(async () => {
  mail = []; urls = []; inbox = []; onSend = () => undefined;
  process.env.PUBLIC_URL = 'https://crm.example.test';
  await sql`truncate companies, suppression, integrations, settings, notifications cascade`;
  await sql`insert into integrations (provider, secret, meta, status) values ('google', ${encrypt('refresh')}, '{"email":"me@example.test"}', 'connected')`;
});

/** A lead whose emails were approved long ago, so every one of them is due. */
async function lead(name: string, steps = [0], status = 'approved') {
  const [c] = await sql`insert into companies (name, status, language) values (${name}, 'demo_ready', 'en') returning id`;
  const email = `${name.toLowerCase()}@example.test`;
  const [ct] = await sql`insert into contacts (company_id, name, email, is_primary) values (${c.id}, ${name}, ${email}, true) returning id`;
  const ids: string[] = [];
  for (const step of steps) ids.push((await sql`insert into messages (company_id, contact_id, channel, step, subject, body, status, scheduled_at) values (${c.id}, ${ct.id}, 'email', ${step}, ${'About ' + name}, 'see http://localhost:3000/demo/a', ${status}, now() - interval '30 days') returning id`)[0].id);
  return { id: c.id as string, email, ids };
}
const states = async (id: string) => (await sql`select status from messages where company_id = ${id} and direction = 'out' order by step`).map((m) => m.status).join();
const header = (raw: string, name: string) => raw.match(new RegExp(`^${name}: (.*)$`, 'mi'))?.[1] ?? '';
const text = (raw: string) => Buffer.from(raw.split('\r\n\r\n')[1], 'base64').toString();

test('leads are written to from the owner\'s Gmail, never through Resend, whose rules forbid cold email', async () => {
  const l = await lead('Nile');
  assert.equal(await cannotSend(), null);
  assert.equal((await sendDueEmails(me)).sent, 1);
  assert.equal(urls.some((u) => u.includes('resend.com')), false);
  assert.equal(header(mail[0], 'To'), 'nile@example.test');
  assert.match(header(mail[0], 'From'), /<me@example\.test>$/);
  assert.match(header(mail[0], 'List-Unsubscribe'), /^<https:\/\/crm\.example\.test\/api\/unsubscribe\?t=.+>, <mailto:me@example\.test\?subject=unsubscribe>$/);
  assert.match(text(mail[0]), /https:\/\/crm\.example\.test\/demo\/a[\s\S]*Unsubscribe here: https:\/\/crm\.example\.test\/unsubscribe\//);
  const [m] = await sql`select status, provider_id from messages where company_id = ${l.id}`;
  assert.deepEqual([m.status, m.provider_id], ['sent', 'g1']);
});

test('while something is missing nothing is sent, and the reason names it', async () => {
  const l = await lead('Nile');
  delete process.env.PUBLIC_URL;
  assert.match((await cannotSend())!.why, /own computer/);
  assert.match((await sendDueEmails(me)).note!, /own computer/);
  process.env.PUBLIC_URL = 'https://crm.example.test';
  await sql`delete from integrations`;
  assert.match((await cannotSend())!.why, /Connect Google/);
  assert.match((await sendDueEmails(me)).note!, /Connect Google/);
  assert.equal(mail.length, 0);
  assert.equal(await states(l.id), 'approved');
});

test('a late approval does not put the whole sequence in one day: each follow-up waits for the one before it', async () => {
  const l = await lead('Nile', [0, 1, 2]);
  await sendDueEmails(me); await sendDueEmails(me);
  assert.equal(await states(l.id), 'sent,approved,approved');
  const older = (days: number) => sql`update messages set sent_at = sent_at - ${days + ' days'}::interval where company_id = ${l.id} and sent_at is not null`;
  await older(2); await sendDueEmails(me);
  assert.equal(await states(l.id), 'sent,approved,approved');
  await older(1); await sendDueEmails(me); await sendDueEmails(me);
  assert.equal(await states(l.id), 'sent,sent,approved');
  await older(4); await sendDueEmails(me);
  assert.equal(await states(l.id), 'sent,sent,sent');
});

test('when the mailbox itself refuses, the run stops and the emails stay approved', async () => {
  const a = await lead('Nile'), b = await lead('Delta');
  let tries = 0; onSend = () => { tries++; return new Response('{"error":{"message":"User-rate limit exceeded"}}', { status: 429 }); };
  const r = await sendDueEmails(me);
  assert.deepEqual([tries, r.sent, r.failed], [1, 0, 0]);
  assert.match(r.note!, /rate limit/);
  assert.deepEqual([await states(a.id), await states(b.id)], ['approved', 'approved']);
});

test('one bad address fails alone, and can be tried again after it is corrected', async () => {
  const bad = await lead('Aswan'), good = await lead('Delta');
  onSend = (raw) => (/aswan@/.test(raw) ? new Response('{"error":{"message":"Invalid To header"}}', { status: 400 }) : undefined);
  const r = await sendDueEmails(me);
  assert.deepEqual([r.sent, r.failed, await states(bad.id), await states(good.id)], [1, 1, 'failed', 'sent']);
  onSend = () => undefined;
  await approveMessage(bad.ids[0], me);
  assert.equal((await sendDueEmails(me)).sent, 1);
});

test('a lead who answered gets no follow-up, without anyone pressing a button, and the answer is saved once', async () => {
  const l = await lead('Nile', [0, 1]);
  await sendDueEmails(me);
  await sql`update messages set sent_at = now() - interval '5 days' where status = 'sent'`;
  inbox = [{ id: 'in1', from: l.email, body: 'Not interested, thanks' }];
  await sendDueEmails(me); await sendDueEmails(me);
  assert.equal(mail.length, 1);
  assert.equal(await states(l.id), 'sent,skipped');
  assert.equal((await sql`select count(*)::int n from messages where direction = 'in'`)[0].n, 1);
});

test('an address Gmail could not deliver to is not written to again', async () => {
  const l = await lead('Nile', [0, 1]);
  await sendDueEmails(me);
  await sql`update messages set sent_at = now() - interval '5 days' where status = 'sent'`;
  inbox = [{ id: 'b1', from: 'mailer-daemon', body: 'Address not found', failed: l.email }];
  await sendDueEmails(me);
  assert.equal(await states(l.id), 'sent,skipped');
});

test('an approved answer to a lead who replied is sent', async () => {
  const l = await lead('Nile', [9]);
  await sql`update companies set status = 'replied' where id = ${l.id}`;
  await sendDueEmails(me);
  assert.equal(await states(l.id), 'sent');
});

test('two runs at the same moment send each email once, and the daily cap holds', async () => {
  for (const n of ['A', 'B', 'C']) await lead(n);
  await sql`insert into settings (key, value) values ('outreach', '{"dailyEmailCap": 2}')`;
  await Promise.all([sendDueEmails(me), sendDueEmails(me)]);
  await sendDueEmails(me);
  const to = mail.map((m) => header(m, 'To'));
  assert.equal(new Set(to).size, to.length);
  assert.equal(to.length, 2);
});

test('when Google ends the connection, it is said and no longer shown as connected', async () => {
  await lead('Nile');
  const old = globalThis.fetch;
  globalThis.fetch = (async (u: string, i: RequestInit) => (String(u).includes('/token') ? new Response('{"error":"invalid_grant"}', { status: 400 }) : old(u, i))) as typeof fetch;
  assert.match((await sendDueEmails(me)).note!, /Connect Google again/);
  globalThis.fetch = old;
  assert.match((await cannotSend())!.why, /Connect Google/);
  assert.equal(mail.length, 0);
});

test('an email without an answer from Gmail is not sent again by itself, because it may have gone out', async () => {
  const l = await lead('Nile');
  onSend = () => { throw new DOMException('This operation was aborted', 'AbortError'); };
  await sendDueEmails(me);
  const [m] = await sql`select status, error from messages where company_id = ${l.id}`;
  assert.equal(m.status, 'failed');
  assert.match(m.error, /Sent folder/);
});

test('an email with only "unsubscribe" as its subject takes the lead off the list', async () => {
  const l = await lead('Nile', [0, 1]);
  await sendDueEmails(me);
  inbox = [{ id: 'u1', from: l.email, subject: 'unsubscribe', body: 'This message was automatically generated by Gmail.' }];
  await sendDueEmails(me);
  assert.equal((await sql`select unsubscribed from companies where id = ${l.id}`)[0].unsubscribed, true);
  assert.equal(await states(l.id), 'sent,skipped');
});

test('Send now on a reply writes from Gmail, and only once', async () => {
  const l = await lead('Nile', [9], 'draft');
  await sendReplyNow(l.ids[0], me);
  await assert.rejects(sendReplyNow(l.ids[0], me), /already sent/);
  assert.equal(mail.length, 1);
  assert.equal(urls.some((u) => u.includes('resend.com')), false);
});

test('the daily run says that approved emails are stuck, once a day', async () => {
  await lead('Nile');
  await sql`delete from integrations`;
  const told = async () => (await sql`select body from notifications where href = '/outreach'`).map((n) => n.body as string);
  await runStage('send'); await runStage('send');
  assert.equal((await told()).length, 1);
  assert.match((await told())[0], /Connect Google/);
});

test('Google is not saved as connected when the box for sending email was left empty', async () => {
  const old = globalThis.fetch;
  const token = (scope: string) => { globalThis.fetch = (async (u: string) => Response.json(String(u).includes('/token') ? { access_token: 't', refresh_token: 'r', scope } : { email: 'me@example.test' })) as typeof fetch; };
  token('openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/calendar.events');
  await assert.rejects(exchangeCode('c'), /Select all/);
  token(SCOPES.join(' '));
  assert.equal(await exchangeCode('c'), 'me@example.test');
  globalThis.fetch = old;
});

test('a public address that is another website is refused, because every demo link there is a 404', async () => {
  const old = globalThis.fetch;
  globalThis.fetch = (async (u: string) => (String(u) === 'https://crm.example.test/oauth-client.json' ? Response.json({ client_name: 'Seifo CRM' }) : new Response('<!doctype html>', { status: 404 }))) as typeof fetch;
  await checkCrmAddress('https://crm.example.test/');
  await assert.rejects(checkCrmAddress('https://portfolio.example.test'), /portfolio\.example\.test is another website/);
  globalThis.fetch = old;
});

test('the online copy uses its own address in links, whatever was typed in Connectors', () => {
  const was = { ...process.env };
  delete process.env.APP_URL;
  Object.assign(process.env, { VERCEL: '1', VERCEL_PROJECT_PRODUCTION_URL: 'crm.example.test', PUBLIC_URL: 'https://portfolio.example.test' });
  assert.equal(publicUrl(), 'https://crm.example.test');
  delete process.env.VERCEL; delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
  Object.assign(process.env, was);
});

test('Google: every part is asked, and one that is switched off is named instead of hiding the others', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string) => {
    const url = String(u);
    if (url.includes('oauth2.googleapis.com/token')) return Response.json({ access_token: 't' });
    if (url.includes('sheets.googleapis.com')) return Response.json({ error: { code: 403, message: 'Google Sheets API has not been used in this project before or it is disabled.' } }, { status: 403 });
    if (url.includes('docs.googleapis.com')) return Response.json({ error: { code: 404, message: 'Requested entity was not found.' } }, { status: 404 }); // the part answered: there is just no such file
    return Response.json({});
  }) as typeof fetch;
  try {
    const r = await googleCheck();
    assert.deepEqual(r.filter((p) => p.ok).map((p) => p.name), ['Gmail', 'Calendar and Meet', 'Drive', 'Docs', 'YouTube', 'Contacts', 'Tasks']);
    assert.match(r.find((p) => p.name === 'Sheets')!.why!, /disabled/);
  } finally { globalThis.fetch = real; }
});

test('Egyptian messages are written with the style guide of the CRM, English ones without it', async () => {
  const { draftMessage, draftReply } = await import('../src/lib/agents/copy');
  const { generateCaptions } = await import('../src/lib/agents/content');
  const old = globalThis.fetch, prompts: string[] = [];
  process.env.GEMINI_API_KEY = 'g';
  globalThis.fetch = (async (_: string, init: RequestInit) => { prompts.push(JSON.parse(bodyOf(init)).messages[0].content); return Response.json({ choices: [{ message: { content: JSON.stringify({ subject: 's', body: 'see https://crm.example.test/demo/a', captions: { x: 'c' } }) } }] }); }) as typeof fetch;
  const lead = { name: 'Nile', source: 'google_maps', channel: 'email', step: 0, demoUrl: 'https://crm.example.test/demo/a' } as const;
  await draftMessage({ ...lead, language: 'ar-eg' }); await draftMessage({ ...lead, language: 'en' }); await draftReply({ lang: 'ar-eg', name: 'Nile', theirMessage: 'بكام؟', bookingUrl: '' }); await generateCaptions('idea', 'post', ['x'], 'ar-eg');
  globalThis.fetch = old; delete process.env.GEMINI_API_KEY;
  assert.deepEqual(prompts.map((p) => /HOW THE ARABIC MUST SOUND/.test(p)), [true, false, true, true]);
  assert.match(prompts[0], /never copy its facts/); assert.match(prompts[0], /Sign as "سيف"/); assert.match(prompts[1], /Sign as "Seif"/);
});

test('the assistant gets the real text of a draft, so it never has to make one up', async () => {
  const { runTool } = await import('../src/lib/agents/tools');
  const l = await lead('Nour', []);
  const r = await runTool('draft_outreach', { lead: l.id }, { id: l.id, name: 'Test', email: 'o@example.test', role: 'owner' });
  const { drafts } = r.result as { drafts: { channel: string; subject: string; body: string }[] };
  const saved = await sql`select subject, body from messages where company_id = ${l.id} order by step`;
  assert.equal(drafts.length, 3);
  assert.deepEqual(drafts.map((d) => [d.subject, d.body]), saved.map((d) => [d.subject, d.body]));
});
