// The tables: applied twice without harm, and usable right after data was copied in from another computer. Private database.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54415;
Object.assign(process.env, { DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1' });
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { logActivity } = await import('../src/lib/activity');
let db: PGlite, server: PGLiteSocketServer;
before(async () => { db = await PGlite.create(); server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 5 }); await server.start(); await applySchema(sql, process.env.DATABASE_URL!); });
after(async () => { await sql.end(); await server.stop(); await db.close(); });
const highest = async () => Number((await sql`select max(id) n from activity_log`)[0].n);

test('after rows were copied in with their own numbers, new activity is still written down', async () => {
  const row = (id: number) => ({ id, actor: 'x', action: 'copied', entity: 'test' });
  await sql`insert into activity_log ${sql([1, 2, 3, 31].map(row))}`;
  await applySchema(sql, process.env.DATABASE_URL!);
  await logActivity({ type: 'system', name: 'x' }, 'did something', 'test');
  assert.equal(await highest(), 32);
});
test('the counter never goes back, so two copies of the CRM cannot take the same number', async () => {
  const [{ n }] = await sql`select nextval('activity_log_id_seq')::int n`; // somebody else is writing number 33 right now
  await applySchema(sql, process.env.DATABASE_URL!);
  await logActivity({ type: 'system', name: 'x' }, 'did something else', 'test');
  assert.equal(n, 33); assert.equal(await highest(), 34);
});
