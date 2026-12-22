// The laptop opens as the owner without a login page. Every other device of the owner waits until the laptop lets it in.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54418;
Object.assign(process.env, { DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'test-secret', APP_URL: 'http://localhost:3000' });
delete process.env.VERCEL;
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { newKey, takeKey, KEY_FILE } = await import('../src/lib/house-key');
const { sessionCookie, userOf } = await import('../src/lib/auth');
const { askDevice, asking, decideDevice, deviceAnswer, deviceName, devices, firstDevice } = await import('../src/lib/devices');
const { POST } = await import('../src/app/api/open/route');

const online = () => { process.env.VERCEL = '1'; process.env.APP_URL = 'https://crm.example.test'; };
const laptop = () => { delete process.env.VERCEL; process.env.APP_URL = 'http://localhost:3000'; };
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1';
let db: PGlite, server: PGLiteSocketServer, owner: { id: string; email: string; name: string; role: 'owner' }, partner: { id: string; email: string; name: string; role: 'partner' };

before(async () => {
  db = await PGlite.create();
  await db.exec(`create schema crm; set search_path to crm;`);
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 5 });
  await server.start();
  await applySchema(sql, process.env.DATABASE_URL!);
  process.chdir(mkdtempSync(join(tmpdir(), 'seifo-key-'))); // the key is a file next to the CRM
  [owner] = await sql`insert into users (email, name, role) values ('o@example.test', 'Seif', 'owner') returning id, email, name, role` as never;
  [partner] = await sql`insert into users (email, name, role) values ('p@example.test', 'Mona', 'partner') returning id, email, name, role` as never;
});
after(async () => { await sql.end(); await server.stop(); await db.close(); });

test('the key of the desktop icon works once, and not for long', () => {
  const key = newKey();
  assert.ok(key.length >= 40);
  assert.equal(takeKey('x'.repeat(key.length)), false);
  assert.equal(takeKey(key), true, 'a wrong try does not spoil it');
  assert.equal(takeKey(key), false, 'the second time it is only a word');
  const old = newKey(), hour = new Date(Date.now() - 3_600_000);
  utimesSync(KEY_FILE(), hour, hour);
  assert.equal(takeKey(old), false);
  assert.notEqual(newKey(), newKey());
});

const open = (key: unknown, host = 'localhost:3000') => POST(new Request('http://localhost:3000/api/open', { method: 'POST', headers: { host, 'content-type': 'application/json' }, body: JSON.stringify({ key }) }));

test('the desktop icon opens the CRM as the owner, without a login page', async () => {
  const r = await open(newKey()), cookie = r.headers.get('set-cookie') ?? '';
  assert.equal(r.status, 200);
  assert.match(cookie, /^seifo_session=/); assert.match(cookie, /httponly/i);
  assert.ok(Number(/max-age=(\d+)/i.exec(cookie)?.[1]) >= 30 * 86400, 'a laptop that sleeps for weeks stays signed in');
  assert.deepEqual(await userOf(/^seifo_session=([^;]+)/.exec(cookie)![1]), { id: owner.id, email: owner.email, name: 'Seif', role: 'owner' });
});

test('nobody else gets in through that door', async () => {
  const key = newKey();
  assert.equal((await open('guess')).status, 403);
  assert.equal((await open(undefined)).status, 403);
  assert.equal((await open(key, 'evil.example:3000')).status, 403, 'a website that points its own name at this computer');
  online();
  assert.equal((await open(key, 'crm.example.test')).status, 403, 'online there is no such door');
  laptop();
  assert.equal((await open(key)).status, 200, 'none of that used the key up');
});

test('a device has a name that its owner recognizes', () => {
  assert.equal(deviceName(PHONE), 'iPhone, Safari');
  assert.equal(deviceName('Mozilla/5.0 (Linux; Android 16; SM-S931B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'), 'Android phone, Chrome');
  assert.equal(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0'), 'Windows computer, Edge');
  assert.equal(deviceName(''), 'Unknown device');
});

test('online the owner comes in only from a device that the laptop let in', async () => {
  const token = async (u: typeof owner | typeof partner, device?: string) => (await sessionCookie(u, { device })).value;
  online();
  assert.equal(await userOf(await token(owner)), null, 'the right password alone is not enough');
  assert.equal((await userOf(await token(partner)))?.role, 'partner', 'other people use their own accounts everywhere');

  const asked = await askDevice(undefined, PHONE);
  assert.equal(asked.status, 'waiting');
  assert.equal(await deviceAnswer(asked.token), 'waiting');
  const [n] = await sql`select title, href, personal from notifications order by created_at desc limit 1`;
  assert.match(n.title, /iPhone, Safari/); assert.equal(n.href, '/settings/team'); assert.equal(n.personal, true);
  assert.deepEqual((await asking()).map((d) => d.id), [asked.id], 'the laptop shows the question by itself');
  await askDevice(asked.token, PHONE);
  assert.equal((await sql`select count(*)::int n from notifications`)[0].n, 1, 'typing the password again does not ring twice');
  assert.equal(await userOf(await token(owner, asked.id)), null, 'still waiting');
  await assert.rejects(decideDevice(asked.id, true), /laptop/, 'a phone cannot let itself in');

  laptop();
  await decideDevice(asked.id, true);
  assert.equal((await asking()).length, 0);
  assert.deepEqual((await devices()).map((d) => [d.name, d.status]), [['iPhone, Safari', 'allowed']]);
  online();
  assert.deepEqual(await deviceAnswer(asked.token), { id: asked.id });
  assert.equal((await userOf(await token(owner, asked.id)))?.role, 'owner');
  assert.equal(await deviceAnswer(asked.token), 'gone', 'the next time the password is asked again');
  assert.equal(await deviceAnswer('made-up'), 'gone');
  const again = await askDevice(asked.token, PHONE);
  assert.deepEqual([again.id, again.status, again.token], [asked.id, 'allowed', asked.token], 'a device that is known does not wait again');

  laptop();
  await decideDevice(asked.id, false);
  online();
  assert.equal(await userOf(await token(owner, asked.id)), null, 'taken back, it is out at once');
  assert.equal((await askDevice(asked.token, PHONE)).status, 'refused');
  const first = await firstDevice(PHONE);
  assert.equal((await userOf(await token(owner, first.id)))?.role, 'owner', 'whoever makes the owner account online is already in');
  process.env.OWNER_DEVICES = 'any';
  assert.equal((await userOf(await token(owner)))?.role, 'owner', 'the way back in when the laptop is lost');
  delete process.env.OWNER_DEVICES;
  laptop();
});
