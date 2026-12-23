// Money that arrives: phone messages, blockchains, and adding it to payments. Also Apollo and the sign-ins of this computer.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54397, dir = mkdtempSync(join(tmpdir(), 'seifo-money-'));
// A stand-in for the Vercel program, so no real account is touched.
writeFileSync(join(dir, 'vc.js'), `let b='';process.stdin.on('data',d=>b+=d).on('end',()=>{const a=process.argv.slice(2);if(a[1]==='/v2/user')console.log(JSON.stringify({user:{username:'tester'}}));else{console.error('Error: not found');process.exit(1)}})`);
Object.assign(process.env, { APP_URL: 'http://localhost:3000', DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'x'.repeat(40), VERCEL_CLI_PATH: join(dir, 'vc.js') });
for (const k of ['VERCEL', 'VERCEL_TOKEN', 'GITHUB_TOKEN_HQ', 'APOLLO_API_KEY']) delete process.env[k];
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { saveSetting } = await import('../src/lib/settings');
const { loadStoredKeys, isStored } = await import('../src/lib/stored-keys');
const { has, vercelReady } = await import('../src/lib/env');
const vercel = await import('../src/lib/integrations/vercel');
const M = await import('../src/lib/money-in');
const { POST } = await import('../src/app/api/webhooks/money/route');
const { findEmails, upsertLead } = await import('../src/lib/agents/leads');
const { encrypt } = await import('../src/lib/crypto');

const TRX = 'TVqTEPUPiTxhzaSnD9xXEvarUQooLibkXM', USDT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', BTC = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
// The names in these tests do not exist, so their addresses are made up here: router.example is inside the house, nomail.example has no mail server.
Object.assign(dns, {
  lookup: async (h: string) => [{ address: h === 'router.example' ? '192.168.1.1' : '93.184.216.34', family: 4 }],
  resolveMx: async (h: string) => { if (h === 'nomail.example') throw Object.assign(new Error('no'), { code: 'ENODATA' }); return [{ exchange: 'mx.' + h, priority: 1 }]; },
});
let db: PGlite, server: PGLiteSocketServer;
before(async () => {
  db = await PGlite.create();
  await db.exec('create schema crm; set search_path to crm;');
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 5 });
  await server.start();
  await applySchema(sql, process.env.DATABASE_URL!);
  await applySchema(sql, process.env.DATABASE_URL!);
});
after(async () => { await sql.end(); await server.stop(); await db.close(); rmSync(dir, { recursive: true, force: true }); });

test('money messages are read, and everything else is dropped', () => {
  const r = M.readMoneyMessage;
  const v = r('تم استلام مبلغ ٥٠٠٫٥٠ جنيه من رقم 01012345678 المسجل باسم أحمد. رصيدك الحالي 9,820.00 جنيه. رقم العملية 004512349876', 'VF-Cash')!;
  assert.deepEqual([v.amount, v.currency, v.source, v.sender, v.ref], [500.5, 'EGP', 'vodafone_cash', '01012345678', '004512349876']);
  const i = r('Your account was credited with EGP 1,250.00 via IPN from sara@instapay. Available balance EGP 8,000', 'CIB')!;
  assert.deepEqual([i.amount, i.source, i.sender], [1250, 'instapay', 'sara@instapay']);
  assert.equal(r('Available balance EGP 8,000. You received EGP 75 from Ali', 'Telda')!.amount, 75);
  assert.equal(r('تم إضافة تحويل لحظي لحسابكم بمبلغ 300 جنيه')!.source, 'instapay');
  for (const t of ['تم خصم 200 جنيه من حسابك', 'تم تحويل مبلغ 500 جنيه إلى 01012345678', 'رمز التأكيد 123456 لاستلام 500 جنيه', 'Your OTP is 4432. Received EGP 10', 'خصم 50% على كل المنتجات', 'You paid EGP 90 at Store', 'وصلك عرض جديد', '']) assert.equal(r(t), null, t);
});

test('the webhook wants the private address, saves once, and keeps no codes', async () => {
  const send = (body: string, secret = M.moneySecret(), type = 'application/json') => POST(new Request(`http://x/api/webhooks/money?secret=${encodeURIComponent(secret)}`, { method: 'POST', body, headers: { 'content-type': type } }));
  const msg = JSON.stringify({ from: 'VF-Cash', text: 'تم استلام مبلغ 700 جنيه من رقم 01112223334 رقم العملية 777000111' });
  assert.equal((await send(msg, 'wrong')).status, 401);
  assert.deepEqual(await (await send(msg)).json(), { money: true, saved: true });
  assert.deepEqual(await (await send(msg)).json(), { money: true, saved: false });
  assert.deepEqual(await (await send('Your OTP is 5521', undefined, 'text/plain')).json(), { money: false });
  assert.equal((await send('{bad')).status, 400);
  assert.equal((await send('{}')).status, 400);
  const [{ n }] = await sql`select count(*)::int n from money_in`;
  assert.equal(n, 1);
  assert.equal((await sql`select 1 from notifications where kind = 'payment'`).length, 1);
});

test('crypto: only real coins, only incoming, old ones quietly, and one bad address does not stop the rest', async () => {
  const t = (o: object) => ({ transaction_id: 'a1', token_info: { address: USDT, decimals: 6 }, block_timestamp: Date.now() - 60_000, from: 'Tsender', to: TRX, type: 'Transfer', value: '25500000', ...o });
  const EVM = '0x' + 'Ab'.repeat(20), urls: string[] = [];
  const op = (o: object) => ({ timestamp: Math.floor(Date.now() / 1000) - 60, transactionHash: '0xe1', tokenInfo: { address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: '6', symbol: 'USDC' }, type: 'transfer', value: '40000000', from: '0xsender', to: EVM.toLowerCase(), ...o });
  globalThis.fetch = (async (u: string) => {
    urls.push(String(u));
    if (String(u).includes('0xbbbb')) return new Response('down', { status: 500 });
    if (String(u).includes('api.ethplorer.io')) return Response.json({ operations: [op({}), op({ transactionHash: '0xfake', tokenInfo: { address: '0xfake', decimals: '6', symbol: 'USDT' } }), op({ transactionHash: '0xout', to: '0xother' })] });
    if (String(u).includes('api.binplorer.com')) return Response.json({ operations: [op({ transactionHash: '0xs1', tokenInfo: { address: '0x55d398326f99059fF775485246999027B3197955', decimals: '18', symbol: 'USDT' }, value: '12500000000000000000' })] });
    if (String(u).includes('trongrid')) return Response.json({ data: [t({}), t({ transaction_id: 'fake', token_info: { address: 'Tfake', decimals: 6 } }), t({ transaction_id: 'dust', value: '1' }), t({ transaction_id: 'out', to: 'Tother' }), t({ transaction_id: 'old', block_timestamp: Date.now() - 9e8, value: '1000000' })] });
    if (String(u).includes('mempool')) return Response.json([{ txid: 'b1', vin: [{ prevout: { scriptpubkey_address: 'other' } }], vout: [{ scriptpubkey_address: BTC, value: 250000 }, { scriptpubkey_address: 'x', value: 9 }], status: { confirmed: true, block_time: 1.7e9 } }, { txid: 'change', vin: [{ prevout: { scriptpubkey_address: BTC } }], vout: [{ scriptpubkey_address: BTC, value: 5e6 }], status: { confirmed: true, block_time: 1.7e9 } }, { txid: 'wait', vin: [], vout: [{ scriptpubkey_address: BTC, value: 5e6 }], status: { confirmed: false } }]);
    return new Response('no', { status: 500 });
  }) as typeof fetch;
  const m = (value: string) => ({ id: crypto.randomUUID(), type: 'crypto' as const, label: '', value, note: '', enabled: true });
  await saveSetting('payments', { methods: [m('0x' + 'b'.repeat(40)), m(EVM), m(TRX), m(BTC)] });
  const before = (await sql`select 1 from notifications`).length;
  const r = await M.syncWallets(true);
  assert.equal(r.added, 5);
  assert.deepEqual(r.problems.map((p) => p.slice(0, 31)), ['0xbbbb…bbbb on Ethereum: 500 : ', '0xbbbb…bbbb on BNB Smart Chain:']); // the address that failed is named, the others went on
  assert.deepEqual((await sql`select ref, amount::float a, currency from money_in where source <> 'vodafone_cash' order by ref`).map((x) => [x.ref, x.a, x.currency]), [['0xe1', 40, 'USDC'], ['0xs1', 12.5, 'USDT'], ['a1', 25.5, 'USDT'], ['b1', 0.0025, 'BTC'], ['old', 1, 'USDT']]);
  assert.equal((await sql`select 1 from notifications`).length, before + 3);
  assert.ok(urls.every((u) => !/etherscan/.test(u)));
  assert.equal((await M.syncWallets(true)).added, 0);
  assert.equal((await M.syncWallets()).problems.length, 0); // not again within five minutes
});

test('an arrival closes the payment link it fits, once; the rest is other income', async () => {
  const lead = await upsertLead({ name: 'Nour Clinic', source: 'manual' } as never);
  const [q] = await sql`insert into payment_requests (token, company_id, title, amount, currency) values ('t1', ${lead.id}, 'Website deposit', 700, 'EGP') returning id`;
  const list = await M.waiting();
  const vf = list.find((x) => x.source === 'vodafone_cash')!, usdt = list.find((x) => x.ref === 'a1')!;
  assert.equal(vf.request_id, q.id); assert.equal(usdt.request_id, null);
  await M.addArrival(vf.id, 'Test', { requestId: q.id });
  await assert.rejects(M.addArrival(vf.id, 'Test'), /already handled/);
  await assert.rejects(M.addArrival(usdt.id, 'Test', { requestId: q.id }), /already closed/); // and it stays available
  await M.addArrival(usdt.id, 'Test');
  assert.deepEqual((await sql`select amount::float a, currency, method, company_id from payments order by amount desc`).map((p) => [p.a, p.currency, p.method, p.company_id]), [[700, 'EGP', 'Vodafone Cash', lead.id], [25.5, 'USDT', 'Crypto (TRON)', null]]);
  assert.equal((await sql`select status, is_client from companies where id = ${lead.id}`)[0].is_client, true);
});

test('the website of a lead gives its email for free, and Apollo is not asked', async () => {
  const lead = await upsertLead({ name: 'Nile Bakery', source: 'manual' } as never);
  await sql`update companies set website = 'https://nile.example' where id = ${lead.id}`;
  const pages: Record<string, string> = {
    'https://nile.example/': '<a href="/contact">Contact</a> <a href="https://agency.example/contact">Theme by</a> <img src="logo@2x.png"> <a href="/menu">Menu</a>',
    'https://nile.example/contact': '<a href="mailto:Info@Nile.example?subject=Hi">Mail</a> <p>nile.bakery@gmail.com</p> hello@agency.example noreply@nile.example <script>var x="dev@sentry.example"</script>',
  };
  const asked: string[] = [];
  globalThis.fetch = (async (u: URL | string) => { asked.push(String(u)); const p = pages[String(u)]; return new Response(p ?? 'no', { status: p ? 200 : 404, headers: { 'content-type': 'text/html' } }); }) as typeof fetch;
  process.env.APOLLO_API_KEY = 'k-test';
  assert.equal(await findEmails(lead.id), 2);
  delete process.env.APOLLO_API_KEY;
  assert.deepEqual(asked, ['https://nile.example/', 'https://nile.example/contact']); // not the agency, not the menu, not Apollo
  assert.deepEqual((await sql`select email, is_primary from contacts where company_id = ${lead.id} and email is not null order by is_primary desc`).map((x) => [x.email, x.is_primary]), [['info@nile.example', true], ['nile.bakery@gmail.com', false]]);
});

test('a website address that leads into the home network is never opened, also not through a redirect', async () => {
  const { siteEmails } = await import('../src/lib/site-emails');
  let asked = 0;
  globalThis.fetch = (async () => { asked++; return new Response(null, { status: 302, headers: { location: 'http://192.168.1.1/admin' } }); }) as typeof fetch;
  for (const u of ['http://127.0.0.1/', 'http://10.0.0.5', 'http://[::1]/', 'http://169.254.169.254/latest', 'http://router.example', 'file:///C:/x', 'https://nile.example:8443/']) await assert.rejects(siteEmails(u), /not a public website/, u);
  assert.equal(asked, 0);
  await assert.rejects(siteEmails('https://nile.example'), /not a public website/);
  assert.equal(asked, 1);
});

test('an address whose domain cannot receive mail is left out', async () => {
  const { siteEmails } = await import('../src/lib/site-emails');
  globalThis.fetch = (async () => new Response('info@nomail.example', { headers: { 'content-type': 'text/html' } })) as typeof fetch;
  assert.deepEqual(await siteEmails('https://nomail.example'), []);
});

test('Apollo: only people who have a work email, saved once, and the key stays out of the address', async () => {
  const lead = await upsertLead({ name: 'Roof Co', source: 'manual', website: 'https://www.roof.example' } as never);
  await sql`update companies set website = 'https://www.roof.example' where id = ${lead.id}`;
  globalThis.fetch = (async () => new Response('nothing here', { headers: { 'content-type': 'text/html' } })) as typeof fetch;
  assert.equal(await findEmails(lead.id), 0); // the website has none and Apollo is not connected
  process.env.APOLLO_API_KEY = 'k-test';
  const urls: string[] = [];
  globalThis.fetch = (async (u: string, init: RequestInit) => {
    if (String(u).includes('roof.example/')) return new Response('nothing here', { headers: { 'content-type': 'text/html' } });
    urls.push(String(u)); assert.equal((init.headers as Record<string, string>)['x-api-key'], 'k-test');
    if (String(u).includes('api_search')) return Response.json({ people: [{ id: '1', has_email: false }, { id: '2', has_email: true }, { id: '3', has_email: true }] });
    return Response.json({ person: String(u).includes('id=2') ? { id: '2', name: 'Sam Lee', title: 'Owner', email: 'Sam@roof.example', email_status: 'verified' } : { id: '3', email: 'email_not_unlocked@domain.com' } });
  }) as typeof fetch;
  assert.equal(await findEmails(lead.id), 1);
  assert.equal(await findEmails(lead.id), 0);
  assert.ok(urls.every((u) => !u.includes('k-test')) && decodeURIComponent(urls[0]).includes('q_organization_domains_list[]=roof.example'));
  assert.deepEqual((await sql`select name, email, role, email_status from contacts where company_id = ${lead.id} and email is not null`).map((x) => ({ ...x })), [{ name: 'Sam Lee', email: 'sam@roof.example', role: 'Owner', email_status: 'valid' }]);
  delete process.env.APOLLO_API_KEY;
});

test('Scrupp is asked last, only when the website and Apollo have nothing, and its free searches are not wasted', async () => {
  const lead = await upsertLead({ name: 'Delta Dent', source: 'manual', website: 'https://www.delta.example' } as never), calls: any[] = [];
  await sql`update companies set website = 'https://www.delta.example' where id = ${lead.id}`;
  await sql`insert into integrations (provider, secret, meta, status) values ('signin:scrupp', ${encrypt(JSON.stringify({ access: 't-1', client: { id: 'c' } }))}, ${sql.json({ key: 'SCRUPP_API_KEY', token: 'https://app.scrupp.com/oauth/token', until: null })}, 'connected')`;
  await loadStoredKeys(true);
  let page = '<a href="mailto:hello@delta.example">Mail</a>', found: object[] = [];
  globalThis.fetch = (async (u: string, init: RequestInit = {}) => {
    if (String(u).includes('delta.example')) return new Response(page, { headers: { 'content-type': 'text/html' } });
    if (String(u).includes('apollo.io')) return Response.json({ people: [] });
    assert.equal(String(u), 'https://mcp.scrupp.com/sn'); assert.equal((init.headers as Record<string, string>).authorization, 'Bearer t-1');
    const m = JSON.parse(String(init.body)); calls.push(m);
    if (m.method === 'initialize') return Response.json({ id: 1, result: { protocolVersion: '2025-06-18' } });
    if (m.method === 'tools/list') return Response.json({ id: 3, result: { tools: [{ name: 'verify_email', inputSchema: { properties: {} } }, { name: 'find_decision_makers', inputSchema: { properties: { domain: { type: 'string' }, limit: { type: 'number' } } } }] } });
    if (m.method !== 'tools/call') return new Response(null, { status: 202 });
    return Response.json({ id: 2, result: { content: [{ type: 'text', text: JSON.stringify({ people: found }) }] } });
  }) as typeof fetch;
  assert.equal(await findEmails(lead.id), 1); assert.equal(calls.length, 0, 'the website had one, so no search was used');
  page = 'nothing here'; process.env.APOLLO_API_KEY = 'k-test'; await sql`delete from contacts where company_id = ${lead.id} and email is not null`;
  found = [{ email: 'Info@delta.example' }, { email: 'mona@delta.example', name: 'Mona Adel', title: 'Owner', email_status: 'valid' }, { email: 'x@other.example' }];
  assert.equal(await findEmails(lead.id), 2); delete process.env.APOLLO_API_KEY;
  const [call] = calls.filter((m) => m.method === 'tools/call'); assert.equal(call.params.name, 'find_decision_makers'); assert.equal(call.params.arguments.domain, 'delta.example'); assert.ok(call.params.arguments.limit <= 5, 'one search is a few people');
  assert.deepEqual((await sql`select name, email, role, email_status, is_primary from contacts where company_id = ${lead.id} and email is not null order by is_primary desc`).map((x) => ({ ...x })), [{ name: 'Mona Adel', email: 'mona@delta.example', role: 'Owner', email_status: 'valid', is_primary: true }, { name: null, email: 'info@delta.example', role: null, email_status: 'unknown', is_primary: false }]);
  await sql`delete from integrations where provider = 'signin:scrupp'`; await loadStoredKeys(true);
});

test('the sign-ins of this computer work only after the owner allows them, and never online', async () => {
  await loadStoredKeys(true);
  assert.equal(vercelReady(), false); assert.equal(has('GITHUB_TOKEN_HQ'), false);
  await saveSetting('signins', { github: false, vercel: true });
  await loadStoredKeys(true);
  assert.equal((await vercel.user()).user.username, 'tester');
  await assert.rejects(vercel.listProjects(), /Vercel: Error: not found/);
  process.env.VERCEL = '1';
  await loadStoredKeys(true);
  assert.equal(vercelReady(), false);
  delete process.env.VERCEL;
  assert.equal(isStored('GITHUB_TOKEN_HQ'), false);
});

test('a sign-in of a service that has none any more does not make it look connected', async () => {
  const { encrypt } = await import('../src/lib/crypto');
  for (const [id, key] of [['windsor', 'WINDSOR_API_KEY'], ['resend', 'RESEND_API_KEY']])
    await sql`insert into integrations (provider, secret, meta, status) values (${'signin:' + id}, ${encrypt('t')}, ${sql.json({ key })}, 'connected')`;
  await loadStoredKeys(true);
  assert.deepEqual([has('WINDSOR_API_KEY'), has('RESEND_API_KEY')], [false, true]);
});
