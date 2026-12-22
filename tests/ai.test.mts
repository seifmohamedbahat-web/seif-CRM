// Models, lead search, study, Claude Code and computer control. Private database, fake services, nothing leaves this computer.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54392;
const tmp = mkdtempSync(join(tmpdir(), 'seifo-test-'));
for (const k of Object.keys(process.env)) if (/^(ANTHROPIC|GEMINI|OPENAI|GROQ|OPENROUTER|LLM)_/.test(k)) delete process.env[k];
Object.assign(process.env, { DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', APP_URL: 'http://localhost:3000', APIFY_TOKEN: 'tok', SITES_DIR: join(tmp, 'sites'), CLAUDE_CODE_PATH: join(import.meta.dirname, 'fake-claude.mjs') });
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { startResearch, syncRun, syncAllRunning } = await import('../src/lib/agents/leads');
const { studyLead, studyAndDraft } = await import('../src/lib/agents/study');
const { buildLeadDemo, buildSite, editSite } = await import('../src/lib/agents/sites');
const { buildFile, childEnv } = await import('../src/lib/claude-code');
const { confirmLabel, runTool, toolsFor } = await import('../src/lib/agents/tools');
const pc = await import('../src/lib/computer');
const llm = await import('../src/lib/llm');
const { heardWake, heardWakeUp, asksNews } = await import('../src/lib/wake');

const me = { type: 'user' as const, name: 'Test' };
const owner = { id: '00000000-0000-0000-0000-000000000001', name: 'Test', email: 'o@example.test', role: 'owner' as const };
let db: PGlite, server: PGLiteSocketServer;
const calls: { url: string; body: any }[] = [];
const items: Record<string, unknown[]> = {};
let runNo = 0;

before(async () => {
  db = await PGlite.create();
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 5 });
  await server.start();
  await applySchema(sql, process.env.DATABASE_URL!);
  await applySchema(sql, process.env.DATABASE_URL!);
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const u = String(url), body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url: u, body });
    if (u.includes('/chat/completions')) return Response.json({ choices: [{ message: { content: 'hello' } }] });
    const start = u.match(/\/acts\/(.+?)\/runs/);
    if (start) { const id = `run${++runNo}`; return Response.json({ data: { id, defaultDatasetId: start[1] } }); }
    if (u.includes('/actor-runs/')) return Response.json({ data: { status: 'SUCCEEDED', defaultDatasetId: 'x' } });
    const ds = u.match(/\/datasets\/(.+?)\/items/);
    return Response.json(ds ? items[ds[1]] ?? [] : {});
  }) as typeof fetch;
});
after(async () => { await sql.end(); await server.stop(); await db.close(); });
const until = async (fn: () => Promise<boolean>) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('timed out'); };

test('any model can be picked per call or per job, and only when its key exists', async () => {
  assert.equal(llm.pick('chat').provider, 'claude_code'); // found on this computer, so no key is needed
  process.env.CLAUDE_CODE_PATH += '.gone';
  assert.equal(llm.pick('chat').provider, 'template');
  process.env.CLAUDE_CODE_PATH = process.env.CLAUDE_CODE_PATH!.replace('.gone', '');
  process.env.GEMINI_API_KEY = 'g'; process.env.OPENAI_API_KEY = 'o';
  assert.equal(llm.activeProvider(), 'gemini');
  assert.deepEqual(llm.pick('chat', 'openai:some-model'), { provider: 'openai', model: 'some-model' });
  assert.equal(llm.parseChoice('groq:x'), null);
  globalThis.__aiChoices = { chat: 'openai:picked' };
  assert.equal(llm.pick('chat').model, 'picked');
  assert.equal(llm.pick('smart').provider, 'gemini');
  await llm.chat({ messages: [{ role: 'user', content: 'hi' }], tier: 'chat' });
  const o = calls.at(-1)!;
  assert.match(o.url, /^https:\/\/api\.openai\.com\/v1\/chat\/completions$/);
  assert.equal('temperature' in o.body || 'max_tokens' in o.body, false);
  await llm.chat({ messages: [{ role: 'user', content: 'hi' }], tier: 'chat', choice: 'gemini:gemini-x' });
  assert.equal(calls.at(-1)!.body.model, 'gemini-x');
  delete process.env.GEMINI_API_KEY; delete process.env.OPENAI_API_KEY; globalThis.__aiChoices = {};
  process.env.LLM_PROVIDER = 'template'; // the fake Claude Code below only builds sites, it does not write
});

test('email leads: several businesses in one search, emails read from Facebook, then studied and drafted', async () => {
  items['compass~crawler-google-places'] = [
    { title: 'Has Site', placeId: 'p0', website: 'https://real-site.com', phone: '1' },
    { title: 'Joe Plumbing', placeId: 'p1', website: 'https://www.facebook.com/joeplumbing', phoneUnformatted: '+17135550100', countryCode: 'US', city: 'Houston', categoryName: 'Plumber', totalScore: 4.8, reviewsCount: 90, reviewsTags: [{ title: 'water heater', count: 9 }] },
    { title: 'Closed Co', placeId: 'p2', permanentlyClosed: true },
  ];
  items['apify~facebook-pages-scraper'] = [{ facebookUrl: 'https://www.facebook.com/joeplumbing', email: 'Joe@example.test' }];
  const { runs } = await startResearch({ mode: 'email', query: 'plumber, roofing company', location: 'Houston, United States', max: 10, write: true }, me);
  assert.deepEqual(calls.at(-1)!.body.searchStringsArray, ['plumber', 'roofing company']);
  const [a, b] = await Promise.all([syncRun(runs[0]), syncRun(runs[0])]);
  assert.equal([a, b].filter((r) => r.created === 1).length, 1, 'two checks at once import the run once');
  const [c] = await sql`select * from companies where source_ref = 'p1'`;
  assert.deepEqual([c.facebook, c.language, c.facts.review_topics, c.channel_pref], ['https://www.facebook.com/joeplumbing', 'en', ['water heater'], 'whatsapp']);
  assert.deepEqual(calls.at(-1)!.body.startUrls, [{ url: 'https://www.facebook.com/joeplumbing' }]);
  await syncAllRunning();
  await until(async () => (await sql`select 1 from agent_runs where agent = 'study-and-write' and status = 'succeeded'`).length === 1);
  const msgs = await sql`select channel, status, body from messages where company_id = ${c.id} order by step`;
  assert.equal(msgs.length, 3);
  assert.ok(msgs.every((m) => m.channel === 'email' && m.status === 'draft'), 'nothing is sent or approved by itself');
  assert.equal((await studyLead(c.id)).good[0], '4.8 stars from 90 reviews');
});

test('LinkedIn leads keep only companies without a site and get a hand-sent draft', async () => {
  const at = [{ headquarter: true, parsed: { city: 'Toronto', countryCode: 'CA' } }];
  items['harvestapi~linkedin-company-search'] = [
    { name: 'With Site', linkedinUrl: 'https://www.linkedin.com/company/a/', website: 'http://a.com' },
    { name: 'No Site Interiors', universalName: 'nosite', linkedinUrl: 'https://www.linkedin.com/company/nosite/', website: null, locations: at, description: 'Kitchens' },
    { name: 'Bad Link', linkedinUrl: 'javascript:alert(1)', website: null },
  ];
  const { runs } = await startResearch({ mode: 'linkedin', query: 'interior design company', location: 'Canada', max: 5 }, me);
  const r = await syncRun(runs[0]);
  assert.deepEqual([r.created, r.skipped], [1, 2]);
  const [c] = await sql`select id, channel_pref, country, city from companies where source = 'linkedin'`;
  assert.deepEqual([c.channel_pref, c.country, c.city], ['linkedin', 'CA', 'Toronto']);
  await studyAndDraft([c.id]);
  assert.deepEqual((await sql`select distinct channel from messages where company_id = ${c.id}`).map((m) => m.channel), ['linkedin']);
});

test('Claude Code builds a demo with a clean environment and the page goes to the same public link', async () => {
  process.env.SECRET_THING = 'x';
  const [c] = await sql`select id from companies where source_ref = 'p1'`;
  const [before] = await sql`select slug from demos where company_id = ${c.id}`;
  const id = await buildLeadDemo(c.id, '', { model: 'sonnet', effort: 'medium' }, me);
  await until(async () => (await sql`select status from builds where id = ${id}`)[0].status !== 'running');
  const [b] = await sql`select * from builds where id = ${id}`;
  assert.deepEqual([b.status, b.session_id, b.result], ['done', 'sess-1', 'Done']);
  const [d] = await sql`select slug, html from demos where company_id = ${c.id}`;
  assert.equal(d.slug, before.slug);
  const seen = JSON.parse(d.html.match(/<!-- (.*) -->/s)[1]);
  assert.ok(seen.prompt.includes('Joe Plumbing'));
  assert.equal(seen.env.some((k: string) => /SECRET|DATABASE|AUTH|APIFY|ANTHROPIC/.test(k)), false);
  assert.ok(seen.args.includes('acceptEdits') && seen.args.includes('Read,Edit,Write,Glob,Grep'));
  assert.equal(childEnv(false).DATABASE_URL, undefined);
  const again = await buildLeadDemo(c.id, 'Make it green', { model: 'sonnet', effort: 'low' }, me);
  await until(async () => (await sql`select status from builds where id = ${again}`)[0].status !== 'running');
  const [x] = await sql`select folder from builds where id = ${again}`;
  assert.equal(x.folder, b.folder);
  assert.match((await sql`select html from demos where company_id = ${c.id}`)[0].html, /--resume","sess-1/);
});

test('a Claude Code account with no credit gives a clear message', async () => {
  const id = await buildSite('Test site', 'NO CREDIT', { model: 'haiku', effort: 'low' }, me);
  await until(async () => (await sql`select status from builds where id = ${id}`)[0].status === 'failed');
  assert.match((await sql`select result from builds where id = ${id}`)[0].result, /no credit/);
  await assert.rejects(() => buildSite('x', 'y', { model: 'sonnet; rm', effort: 'low' }, me), /Pick a model/);
});

test('Claude Code changes a live site: private copy, pull request, main branch untouched', async () => {
  const { execFileSync } = await import('node:child_process');
  const { existsSync, readFileSync } = await import('node:fs');
  const origin = join(tmp, 'gh', 'acme', 'shop.git'), work = join(tmp, 'work');
  const g = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  mkdirSync(origin, { recursive: true }); mkdirSync(work);
  g(origin, 'init', '--bare', '-b', 'trunk'); g(work, 'init', '-b', 'trunk');
  writeFileSync(join(work, 'page.html'), 'old'); g(work, 'add', '-A'); g(work, 'commit', '-m', 'first'); g(work, 'push', origin.replaceAll('\\', '/'), 'trunk');
  const main = g(origin, 'rev-parse', 'trunk');
  Object.assign(process.env, { GITHUB_GIT_BASE: 'file:///' + join(tmp, 'gh').replaceAll('\\', '/').replace(/^\//, ''), GITHUB_API_BASE: 'http://github.test', GITHUB_TOKEN_HQ: 'secret-token' });
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string, i: RequestInit = {}) => { if (!String(u).startsWith('http://github.test')) return real(u, i); calls.push({ url: String(u), body: JSON.parse(String(i.body)) }); return Response.json({ number: 7, html_url: 'https://github.test/pr/7', head: { sha: 'x' } }); }) as typeof fetch;
  const wait = async (id: string) => { await until(async () => (await sql`select status from builds where id = ${id}`)[0].status !== 'running'); return (await sql`select * from builds where id = ${id}`)[0]; };
  const o = { model: 'opus', effort: 'high' };

  const b = await wait(await editSite('acme/shop', 'hq', 'Make a new home page', o, me));
  assert.deepEqual([b.status, b.kind, b.repo, b.scope], ['done', 'repo', 'acme/shop', 'hq'], b.result);
  const [cr] = await sql`select * from change_requests where repo = 'acme/shop'`;
  assert.deepEqual([cr.pr_number, cr.status, calls.at(-1)!.body.base], [7, 'open', 'trunk']);
  assert.equal(g(origin, 'rev-parse', 'trunk'), main, 'the live branch did not move');
  assert.equal(g(origin, 'rev-parse', cr.branch), cr.head_sha);
  assert.equal(existsSync(join(b.folder, '.git')), false, 'Git data is outside the folder Claude Code writes in');
  const seen = readFileSync(join(b.folder, 'index.html'), 'utf8');
  assert.equal(/secret-token|GIT_CONFIG|GITHUB/.test(seen), false, 'Claude Code never gets the token');
  assert.equal(readFileSync(`${b.folder}.git/config`, 'utf8').includes('extraheader'), false);

  const again = await wait(await buildSite('', 'Make it shorter', o, me, b.id));
  assert.equal(again.status, 'done', again.result);
  const [cr2] = await sql`select * from change_requests where repo = 'acme/shop'`;
  assert.notEqual(cr2.head_sha, cr.head_sha, 'the same pull request got the second change');
  await sql`update change_requests set status = 'merged' where id = ${cr.id}`;
  await assert.rejects(() => buildSite('', 'More', o, me, b.id), /already published/);
  const env = await wait(await editSite('acme/shop', 'hq', 'WRITE ENV', o, me));
  assert.match(env.result, /may hold secrets/);
  await assert.rejects(() => editSite('../x', 'hq', 'y', o, me), /Pick a site/);
  globalThis.fetch = real; delete process.env.GITHUB_TOKEN_HQ; delete process.env.GITHUB_API_BASE; delete process.env.GITHUB_GIT_BASE;
});

test('previews never leave the site folder', () => {
  const dir = join(tmp, 'p'); mkdirSync(dir); writeFileSync(join(dir, 'index.html'), 'x'); writeFileSync(join(dir, '.env'), 'x'); writeFileSync(join(tmp, 'outside.html'), 'x');
  assert.equal(buildFile(dir, ['index.html']), join(dir, 'index.html'));
  for (const bad of [['..', 'outside.html'], ['.env'], ['..\\outside.html'], ['C:\\Windows\\win.ini'], ['nope.html']]) assert.equal(buildFile(dir, bad), null, bad.join('/'));
});

test('computer control: only the owner, only locally, and risky steps wait for Confirm', async () => {
  const has = (r: 'owner' | 'sales') => toolsFor(r).some((t) => t.def.name.startsWith('computer_'));
  assert.deepEqual([has('owner'), has('sales')], [true, false]);
  assert.equal((await runTool('computer_open_app', { app: 'calculator' }, { ...owner, role: 'sales' })).ok, false);
  process.env.VERCEL = '1';
  assert.equal(has('owner'), false);
  assert.match(String((await runTool('computer_open_app', { app: 'calculator' }, owner)).result), /own computer/);
  delete process.env.VERCEL;
  assert.equal(confirmLabel('computer_open_website', { url: 'https://www.youtube.com' }), null);
  for (const url of ['https://evil.test', 'https://www.google.com/search?q=secret', 'https://google.com.evil.test']) assert.ok(confirmLabel('computer_open_website', { url }), url);
  assert.ok(confirmLabel('computer_open_file', {}) && confirmLabel('computer_task', {}));
  assert.throws(() => pc.parseSite('file:///C:/Windows'));
  assert.throws(() => pc.ownPath(process.env.SystemRoot ?? '/etc'));
  const apps = [{ name: 'Google Chrome', path: 'a' }, { name: 'Visual Studio Code', path: 'b' }, { name: 'Chrome Remote', path: 'c' }];
  assert.deepEqual([pc.matchApp('vs code', apps)?.path, pc.matchApp('google chrome', apps)?.path, pc.matchApp('nothing', apps)], ['b', 'a', null]);
});

test('"Hey Seifo" is heard in English and Arabic, with the command after it', () => {
  assert.equal(heardWake('Hey Seifo open Chrome'), 'open Chrome');
  assert.equal(heardWake('يا سيفو افتح كروم'), 'افتح كروم');
  assert.equal(heardWake('هاي سيفو'), '');
  for (const no of ['I will call Seif later', 'بكرة هكلم سيف', 'safety first']) assert.equal(heardWake(no), null, no);
  for (const yes of ['Hey Seif wake up', 'hey Seif, wake up!', 'hey safe wake up', 'Hey, Steve wake up', 'هي سيف ويك اب', 'هاي سيف ويك أب', 'اصحى يا سيف', 'يا سيفو اصحى', 'Seifo wake up']) assert.equal(heardWakeUp(yes), true, yes);
  for (const no of ['I will call Seif later', 'بكرة هكلم سيف', 'I wake up at seven', 'he should wake up early', 'هي صحيت من النوم', 'Hey Seifo open Chrome']) assert.equal(heardWakeUp(no), false, no);
  for (const yes of ['ايه الاخبار', 'قولي الأخبار', "what's the news", 'What is new?'.replace('What is', "What's")]) assert.equal(asksNews(yes), true, yes);
  for (const no of ['write a news article about my new Shopify store and post it on my LinkedIn', 'افتح كروم']) assert.equal(asksNews(no), false, no);
});

test('LinkedIn: the sign-in is stored encrypted, posts wait for Confirm, and an old sign-in is refused', async () => {
  const li = await import('../src/lib/integrations/linkedin');
  Object.assign(process.env, { LINKEDIN_CLIENT_ID: 'id', LINKEDIN_CLIENT_SECRET: 'sec', AUTH_SECRET: 'x'.repeat(40) });
  assert.match(li.authUrl('s'), /scope=openid\+profile\+email\+w_member_social/);
  const old = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const u = String(url);
    if (u.endsWith('/accessToken')) return Response.json({ access_token: 'secret-token', expires_in: 5184000 });
    if (u.endsWith('/userinfo')) { assert.equal(new Headers(init.headers).get('authorization'), 'Bearer secret-token'); return Response.json({ sub: 'abc', name: 'Test Person' }); }
    if (u.endsWith('/ugcPosts')) { assert.equal(JSON.parse(String(init.body)).author, 'urn:li:person:abc'); return Response.json({ id: 'urn:li:share:1' }, { status: 201 }); }
    throw new Error('unexpected ' + u);
  }) as typeof fetch;
  assert.equal(await li.exchangeCode('c'), 'Test Person');
  const [row] = await sql`select secret from integrations where provider = 'linkedin'`;
  assert.equal(String(row.secret).includes('secret-token'), false);
  assert.ok(confirmLabel('post_to_linkedin'));
  assert.equal((await runTool('post_to_linkedin', { text: 'hi' }, owner)).ok, false);
  assert.equal((await runTool('post_to_linkedin', { text: 'hi', user_confirmed: true }, { ...owner, role: 'content' })).ok, false);
  assert.deepEqual((await runTool('post_to_linkedin', { text: 'hi', user_confirmed: true }, owner)).result, { id: 'urn:li:share:1', url: 'https://www.linkedin.com/feed/update/urn:li:share:1' });
  await sql`update integrations set meta = meta || '{"expires":"2020-01-01T00:00:00Z"}' where provider = 'linkedin'`;
  assert.equal((await li.linkedinStatus()).expired, true);
  await assert.rejects(() => li.publishLinkedIn('hi'), /expired/);
  globalThis.fetch = old;
});

test('emails are held while their links only open on this computer', async () => {
  const { sendDueEmails } = await import('../src/lib/agents/outreach');
  const { withPublicLinks } = await import('../src/lib/local');
  await sql`insert into integrations (provider, meta, status) values ('google', '{"email":"t@example.test"}', 'connected') on conflict (provider) do update set meta = excluded.meta, status = 'connected'`;
  const n = calls.length;
  assert.match((await sendDueEmails(me)).note ?? '', /own computer/);
  assert.equal(calls.length, n);
  process.env.PUBLIC_URL = 'https://crm.example.test/';
  assert.equal(withPublicLinks('see http://localhost:3000/demo/a'), 'see https://crm.example.test/demo/a');
  assert.equal((await sendDueEmails(me)).note, undefined);
  delete process.env.PUBLIC_URL;
});
