// Who sees and does what: the pages, the menu, the tools of the agent, and who may give which role.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54419;
Object.assign(process.env, { DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'test-secret', APP_URL: 'http://localhost:3000', PUBLIC_URL: 'https://crm.example.test' });
delete process.env.VERCEL;
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { can, ROLES, ROLE_LABEL, ROLE_OPENS, rolesToGive } = await import('../src/lib/rbac');
const { menuFor, OPENS } = await import('../src/lib/menu');
const { toolsFor, runTool } = await import('../src/lib/agents/tools');
const { system } = await import('../src/lib/agents/chat');
const { changeRole, invite, setPerson } = await import('../src/lib/people');
const { bellFor, markRead, notify } = await import('../src/lib/notify');
const { OWN_SIGNIN } = await import('../src/lib/connectors');

let db: PGlite, server: PGLiteSocketServer;
const person = (role: (typeof ROLES)[number]) => ({ id: '00000000-0000-0000-0000-000000000009', name: 'Test', email: 't@example.test', role });
const tools = (role: (typeof ROLES)[number]) => toolsFor(role).map((t) => t.def.name);
const menu = (role: (typeof ROLES)[number]) => menuFor(role).flatMap((g) => g.items.map((i) => i.href));

before(async () => {
  db = await PGlite.create();
  await db.exec(`create schema crm; set search_path to crm;`);
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 5 });
  await server.start();
  await applySchema(sql, process.env.DATABASE_URL!);
});
after(async () => { await sql.end(); await server.stop(); await db.close(); });

test('a partner opens everything, except what is private to the owner', () => {
  assert.deepEqual(menu('owner').filter((h) => h !== '/calls'), menu('partner'), 'the owner has Calls, which are private'); assert.ok(menu('owner').includes('/calls') && !menu('partner').includes('/calls'));
  const own = tools('owner').filter((t) => !tools('partner').includes(t));
  for (const t of ['computer_do', 'computer_look', 'find_google_files', 'read_google_file', 'save_google_doc', 'post_to_linkedin']) assert.ok(own.includes(t), `${t} is the owner's`);
  for (const t of ['log_payment', 'send_due_emails', 'save_deal', 'get_news', 'run_lead_research']) assert.ok(tools('partner').includes(t), `${t} is for the partner too`);
  assert.equal(can('partner', 'team', 'full'), true);
  assert.equal(can('partner', 'personal'), false);
});

test('sales has the outreach part and its agent, and no money', () => {
  assert.deepEqual(menu('sales'), ['/dashboard', '/leads', '/leads/pipeline', '/clients', '/followups', '/meetings', '/outreach', '/analytics', '/seifo']);
  for (const t of ['search_leads', 'draft_outreach', 'approve_outreach', 'create_demo', 'add_followup', 'create_meeting', 'get_numbers']) assert.ok(tools('sales').includes(t), t);
  for (const t of ['log_payment', 'get_profit', 'save_deal', 'get_deal', 'list_clients', 'add_expense', 'generate_content', 'get_news', 'find_google_files', 'computer_do']) assert.ok(!tools('sales').includes(t), t);
  assert.equal(can('sales', 'money'), false);
});

test('finance has the money part and its agent, and no outreach', () => {
  assert.deepEqual(menu('finance'), ['/dashboard', '/clients', '/consultations', '/finances', '/invoices', '/expenses', '/projects', '/analytics', '/reports', '/seifo']);
  for (const t of ['log_payment', 'add_expense', 'get_profit', 'money_arrived', 'get_deal', 'save_deal', 'list_clients', 'get_numbers', 'affiliate_earnings']) assert.ok(tools('finance').includes(t), t);
  for (const t of ['search_leads', 'get_lead', 'draft_outreach', 'send_due_emails', 'create_demo', 'generate_content', 'get_news', 'find_google_files', 'computer_do']) assert.ok(!tools('finance').includes(t), t);
});

test('the agent answers each role only about its own part', async () => {
  const ask = (role: 'sales' | 'finance' | 'owner', about: string) => runTool('get_numbers', { about }, person(role));
  assert.equal((await ask('sales', 'outreach')).ok, true);
  assert.equal((await ask('sales', 'money')).ok, false);
  assert.equal((await ask('finance', 'money')).ok, true);
  assert.equal((await ask('finance', 'outreach')).ok, false);
  assert.equal((await ask('owner', 'outreach')).ok, true);
  assert.match(await system(person('sales'), false), /Sales agent/);
  assert.match(await system(person('finance'), false), /Finance agent/);
  assert.doesNotMatch(await system(person('owner'), false), /Sales agent|Finance agent/);
  assert.deepEqual((['owner', 'partner', 'sales', 'finance', 'content'] as const).map((r) => menuFor(r).flatMap((g) => g.items).find((i) => i.href === '/seifo')!.label), ['Ask Seifo', 'Ask Seifo', 'Sales agent', 'Finance agent', 'Content agent']);
});

test('the menu and the pages follow the same list', () => {
  for (const role of ROLES) for (const href of menu(role)) assert.equal(OPENS[href](role), true, `${role} ${href}`);
  for (const href of Object.keys(OPENS)) {
    const file = `src/app/(app)${href}/page.tsx`;
    assert.ok(existsSync(file), file);
    assert.ok(readFileSync(file, 'utf8').includes(`openPage('${href}')`), `${href} is guarded with its own rule`);
  }
});

test('every role that can be given says what it opens', () => {
  for (const role of ROLES) { assert.ok(ROLE_LABEL[role]); if (role !== 'owner') assert.ok(ROLE_OPENS[role].length > 20, role); }
  assert.equal(ROLE_LABEL.partner, 'Partner'); assert.equal(ROLE_LABEL.finance, 'Finance');
  assert.deepEqual(rolesToGive('owner').slice(0, 3), ['partner', 'sales', 'finance']);
  assert.ok(!rolesToGive('owner').includes('owner'), 'there is one admin');
  assert.ok(!rolesToGive('partner').includes('partner'), 'only the owner takes a partner');
  assert.deepEqual(rolesToGive('sales'), []);
});

test('the bell of a partner leaves out what is private, and everybody has read their own', async () => {
  const [o] = await sql`insert into users (email, name, role) values ('bell-o@example.test', 'O', 'owner') returning id, role`, [p] = await sql`insert into users (email, name, role) values ('bell-p@example.test', 'P', 'partner') returning id, role`;
  await notify({ kind: 'lead', title: 'New lead: Cafe' });
  await notify({ kind: 'access', title: 'iPhone wants to open your CRM', personal: true });
  const owner = o as never, partner = p as never, titles = async (u: never) => (await bellFor(u)).items.map((n) => n.title);
  assert.deepEqual(await titles(owner), ['iPhone wants to open your CRM', 'New lead: Cafe']);
  assert.deepEqual(await titles(partner), ['New lead: Cafe']);
  assert.deepEqual([(await bellFor(owner)).unread, (await bellFor(partner)).unread], [2, 1]);
  await markRead(partner);
  assert.deepEqual([(await bellFor(owner)).unread, (await bellFor(partner)).unread], [2, 0], 'the owner still sees it as new');
  await markRead(owner, (await bellFor(owner)).items[0].id);
  assert.equal((await bellFor(owner)).unread, 1);
  assert.deepEqual([...OWN_SIGNIN].sort(), ['google', 'linkedin'], 'only the owner signs in there');
});

test('people are added with a link that opens outside this laptop, and nobody can touch the owner', async () => {
  const [boss] = await sql`insert into users (email, name, role, password_hash) values ('boss@example.test', 'Seif', 'owner', 'x') returning id`, owner = { ...person('owner'), id: boss.id as string };
  const { link } = await invite(owner, ' Mona@Example.test ', 'partner');
  assert.match(link, /^https:\/\/crm\.example\.test\/accept-invite\/[\w-]{20,}$/);
  const [mona] = await sql`select id, email, role, status from users where email = 'mona@example.test'`;
  assert.deepEqual([mona.role, mona.status], ['partner', 'invited']);
  await sql`update users set status = 'active', password_hash = 'x' where id = ${mona.id}`;
  await assert.rejects(invite(owner, 'mona@example.test', 'sales'), /already has an account/);
  await assert.rejects(invite(owner, 'x@example.test', 'owner'), /role/);
  await assert.rejects(invite(owner, 'not an email', 'sales'), /email/);

  const partner = { ...person('partner'), id: mona.id as string };
  const ali = await invite(partner, 'ali@example.test', 'finance');
  assert.ok(ali.link);
  await assert.rejects(invite(partner, 'y@example.test', 'partner'), /owner/i);
  await assert.rejects(changeRole(partner, boss.id, 'sales'), /owner/i);
  await assert.rejects(setPerson(partner, boss.id, 'disabled'), /owner/i);
  await assert.rejects(changeRole(partner, mona.id, 'sales'), /yourself/);
  const [a] = await sql`select id from users where email = 'ali@example.test'`;
  await sql`update users set status = 'active', password_hash = 'x' where id = ${a.id}`;
  await assert.rejects(changeRole(partner, a.id, 'partner'), /owner/i);
  await assert.rejects(changeRole(owner, a.id, 'owner'), /role/);
  await changeRole(owner, a.id, 'sales'); await setPerson(owner, a.id, 'disabled');
  assert.deepEqual({ ...(await sql`select role, status from users where id = ${a.id}`)[0] }, { role: 'sales', status: 'disabled' });
  await assert.rejects(setPerson(owner, boss.id, 'disabled'), /yourself/);
});
