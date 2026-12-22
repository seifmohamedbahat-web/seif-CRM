// Money that arrives: phone messages, blockchains, and adding it to payments. Also Apollo and the sign-ins of this computer.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54397, dir = mkdtempSync(join(tmpdir(), 'seifo-money-'));
// A stand-in for the Vercel program, so no real account is touched.
writeFileSync(join(dir, 'vc.js'), `let b='';process.stdin.on('data',d=>b+=d).on('end',()=>{const a=process.argv.slice(2);if(a[1]==='/v2/user')console.log(JSON.stringify({user:{username:'tester'}}));else if(a.includes('POST'))console.log(JSON.stringify({id:'p1',name:JSON.parse(b).name}));else{console.error('Error: not found');process.exit(1)}})`);
Object.assign(process.env, { APP_URL: 'http://localhost:3000', DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'x'.repeat(40), VERCEL_CLI_PATH: join(dir, 'vc.js') });
for (const k of ['VERCEL', 'VERCEL_TOKEN', 'GITHUB_TOKEN_HQ', 'APOLLO_API_KEY', 'HUNTER_API_KEY', 'ETHERSCAN_API_KEY']) delete process.env[k];
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { saveSetting } = await import('../src/lib/settings');
const { loadStoredKeys, isStored } = await import('../src/lib/stored-keys');
const { has, vercelReady } = await import('../src/lib/env');
const vercel = await import('../src/lib/integrations/vercel');
const M = await import('../src/lib/money-in');
const { POST } = await import('../src/app/api/webhooks/money/route');
const { findEmails, upsertLead } = await import('../src/lib/agents/leads');

const TRX = 'TVqTEPUPiTxhzaSnD9xXEvarUQooLibkXM', USDT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', BTC = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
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
  globalThis.fetch = (async (u: string) => {
    if (String(u).includes('trongrid')) return Response.json({ data: [t({}), t({ transaction_id: 'fake', token_info: { address: 'Tfake', decimals: 6 } }), t({ transaction_id: 'dust', value: '1' }), t({ transaction_id: 'out', to: 'Tother' }), t({ transaction_id: 'old', block_timestamp: Date.now() - 9e8, value: '1000000' })] });
    if (String(u).includes('mempool')) return Response.json([{ txid: 'b1', vin: [{ prevout: { scriptpubkey_address: 'other' } }], vout: [{ scriptpubkey_address: BTC, value: 250000 }, { scriptpubkey_address: 'x', value: 9 }], status: { confirmed: true, block_time: 1.7e9 } }, { txid: 'change', vin: [{ prevout: { scriptpubkey_address: BTC } }], vout: [{ scriptpubkey_address: BTC, value: 5e6 }], status: { confirmed: true, block_time: 1.7e9 } }, { txid: 'wait', vin: [], vout: [{ scriptpubkey_address: BTC, value: 5e6 }], status: { confirmed: false } }]);
    return new Response('no', { status: 500 });
  }) as typeof fetch;
  const m = (value: string) => ({ id: crypto.randomUUID(), type: 'crypto' as const, label: '', value, note: '', enabled: true });
  await saveSetting('payments', { methods: [m('0x' + 'a'.repeat(40)), m(TRX), m(BTC)] });
  const before = (await sql`select 1 from notifications`).length;
  const r = await M.syncWallets(true);
  assert.equal(r.added, 3);
  assert.equal(r.problems.length, 1); // Ethereum without a key
  assert.match(r.problems[0], /Etherscan/);
  assert.deepEqual((await sql`select ref, amount::float a, currency from money_in where source <> 'vodafone_cash' order by ref`).map((x) => [x.ref, x.a, x.currency]), [['a1', 25.5, 'USDT'], ['b1', 0.0025, 'BTC'], ['old', 1, 'USDT']]);
  assert.equal((await sql`select 1 from notifications`).length, before + 1);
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

test('Apollo: only people who have a work email, saved once, and the key stays out of the address', async () => {
  const lead = await upsertLead({ name: 'Roof Co', source: 'manual', website: 'https://www.roof.example' } as never);
  await sql`update companies set website = 'https://www.roof.example' where id = ${lead.id}`;
  await assert.rejects(findEmails(lead.id), /Connect Apollo/);
  process.env.APOLLO_API_KEY = 'k-test';
  const urls: string[] = [];
  globalThis.fetch = (async (u: string, init: RequestInit) => {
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

test('the sign-ins of this computer work only after the owner allows them, and never online', async () => {
  await loadStoredKeys(true);
  assert.equal(vercelReady(), false); assert.equal(has('GITHUB_TOKEN_HQ'), false);
  await saveSetting('signins', { github: false, vercel: true });
  await loadStoredKeys(true);
  assert.equal((await vercel.user()).user.username, 'tester');
  assert.equal((await vercel.createProject('demo-site', 'a/b')).url, 'https://demo-site.vercel.app');
  await assert.rejects(vercel.latestDeployment('x'), /Vercel: Error: not found/);
  process.env.VERCEL = '1';
  await loadStoredKeys(true);
  assert.equal(vercelReady(), false);
  delete process.env.VERCEL;
  assert.equal(isStored('GITHUB_TOKEN_HQ'), false);
});

test('a sign-in of a service that has none any more does not make it look connected', async () => {
  const { encrypt } = await import('../src/lib/crypto');
  for (const [id, key] of [['bland', 'BLAND_API_KEY'], ['resend', 'RESEND_API_KEY']])
    await sql`insert into integrations (provider, secret, meta, status) values (${'signin:' + id}, ${encrypt('t')}, ${sql.json({ key })}, 'connected')`;
  await loadStoredKeys(true);
  assert.deepEqual([has('BLAND_API_KEY'), has('RESEND_API_KEY')], [false, true]);
});
