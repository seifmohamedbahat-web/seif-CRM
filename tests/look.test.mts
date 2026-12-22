// The laptop keeps what it read, so a page does not wait for a database in Ireland. In memory (port 54425).
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
const url = 'postgres://postgres:postgres@127.0.0.1:54425/postgres';
Object.assign(process.env, { DATABASE_URL: url, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'x'.repeat(40), KEEP_READS: '1' });
const db = await PGlite.create(); await db.exec('create schema crm; set search_path to crm; create table crm.t (id int, name text, at timestamptz default now()); create table crm.asked (n int)');
const server = new PGLiteSocketServer({ db, port: 54425, host: '127.0.0.1' }); await server.start();
const { sql, look, forget, changes } = await import('../src/lib/db');
after(async () => { await sql.end({ timeout: 1 }); await server.stop(); await db.close(); });
const w = (ms: number) => new Promise((r) => setTimeout(r, ms));
const outside = (q: string) => db.exec(q); // a change that did not come through this program
beforeEach(async () => { await outside(`truncate crm.t; insert into crm.t values (1, 'a')`); await forget(); });

test('the second look is there at once and shows what was read; soon after it is up to date, and says that it changed', async () => {
  const read = () => look`select id, name from t where id = ${1}`; assert.equal((await read())[0].name, 'a'); await outside(`update crm.t set name = 'b'`);
  const n = changes(); await w(1600); assert.equal((await read())[0].name, 'a'); await w(150); assert.equal(changes(), n + 1); assert.equal((await read())[0].name, 'b'); await w(150); assert.equal(changes(), n + 1, 'nothing changed, nothing said');
});
test('after a change made here nobody sees the old number', async () => { const read = () => look`select name from t`; await read(); await sql`update t set name = 'c'`; await forget(); assert.equal((await read())[0].name, 'c'); });
test('parts of a question belong to it, and other values are another question', async () => {
  const by = (id: number, up: boolean) => look`select name from t where ${up ? sql`id = ${id}` : sql`id <> ${id}`}`; assert.equal((await by(1, true)).length, 1); assert.equal((await by(1, false)).length, 0); assert.equal((await by(2, true)).length, 0); assert.equal((await by(1, true)).length, 1);
});
test('what a page does with its rows does not reach the next page', async () => { const read = () => look`select id, name from t`; const a = await read(); a[0].name = 'spoiled'; a.pop(); assert.equal((await read())[0].name, 'a'); });
test('a change is never kept, and a failed question is asked again', async () => {
  await look`insert into t values (2, 'x')`; await look`insert into t values (2, 'x')`; assert.equal((await sql`select 1 from t where id = 2`).length, 2);
  await assert.rejects(look`select nothing_like_this from t`); await assert.rejects(look`select nothing_like_this from t`);
});
test('online nothing is kept', async () => { process.env.KEEP_READS = '0'; try { await look`select name from t`; await outside(`update crm.t set name = 'z'`); assert.equal((await look`select name from t`)[0].name, 'z'); } finally { process.env.KEEP_READS = '1'; } });
test('the agent never answers from what was kept', async () => { const { asFresh } = await import('../src/lib/db'); const read = () => look`select name from t`; await read(); await outside(`update crm.t set name = 'now'`); assert.equal((await asFresh(read))[0].name, 'now'); });
