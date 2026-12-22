// The numbers and posts of Instagram and Facebook, read through Metricool, without a developer app. Private database, a fake Metricool.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54416;
for (const k of Object.keys(process.env)) if (/^(META|TIKTOK|GOOGLE|GEMINI|OPENROUTER|METRICOOL)/.test(k)) delete process.env[k];
Object.assign(process.env, { DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'x'.repeat(40), APP_URL: 'http://localhost:3000' });
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { encrypt } = await import('../src/lib/crypto');
const { loadStoredKeys } = await import('../src/lib/stored-keys');
const metricool = await import('../src/lib/integrations/metricool');
const { syncSocial } = await import('../src/lib/agents/analytics');
const { syncPosts } = await import('../src/lib/agents/social');
const { agentActor } = await import('../src/lib/activity');

/** What the fake Metricool answers: for every number its values, a row after a row. */
let table: Record<string, (string | null)[][]> = {}, networks: Record<string, string | null> = {}, asked: { name: string; args: any }[] = [], down = false;
const COLUMNS: Record<string, string[]> = {
  IGEV: ['IGEV01', 'IGEV06', 'evdate'], FBEV: ['FBEV17', 'evdate'], IGRE: ['IGRE04', 'IGRE02', 'IGRE03', 'IGRE06', 'IGRE23', 'IGRE10', 'IGRE07', 'IGRE21', 'IGRE12', 'IGRE11'],
  IGPO: ['IGPO04', 'IGPO02', 'IGPO03', 'IGPO06', 'IGPO28', 'IGPO13', 'IGPO08'], FBPO: ['FBPO04', 'FBPO02', 'FBPO03', 'FBPO06', 'FBPO11', 'FBPO13'], FBRE: ['FBRE03', 'FBRE02', 'FBRE05', 'FBRE06', 'FBRE10', 'FBRE08'],
};
let db: PGlite, server: PGLiteSocketServer;
before(async () => {
  db = await PGlite.create();
  await db.exec('create schema crm; set search_path to crm;');
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 5 });
  await server.start();
  await applySchema(sql, process.env.DATABASE_URL!);
  globalThis.fetch = (async (u: string, init: RequestInit = {}) => {
    assert.equal(String(u), 'https://ai.metricool.com/mcp', 'nobody else is asked'); assert.equal((init.headers as Record<string, string>).authorization, 'Bearer m-1');
    const m = JSON.parse(String(init.body));
    if (m.method === 'initialize') return Response.json({ id: 1, result: { protocolVersion: '2025-06-18' } });
    if (m.method !== 'tools/call') return new Response(null, { status: 202 });
    asked.push({ name: m.params.name, args: m.params.arguments });
    if (down) return new Response('busy', { status: 503 });
    const say = (o: unknown) => Response.json({ id: 2, result: { content: [{ type: 'text', text: JSON.stringify(o) }] } });
    if (m.params.name === 'getBrandSettings') return say({ data: [{ id: 77, label: 'seif', networksData: networks }] });
    assert.ok(!m.params.arguments.metrics.includes('FBEV20'), 'the free plan has no reach of a Facebook page, and then it gives nothing at all');
    const kind = String(m.params.arguments.metrics[0]).slice(0, 4), rows = table[kind] ?? [];
    return say({ headers: [{ columns: COLUMNS[kind], rowCount: rows.length }], rows });
  }) as typeof fetch;
});
after(async () => { await sql.end(); await server.stop(); await db.close(); });
beforeEach(async () => {
  asked = []; down = false; table = {}; networks = { instagramData: 'seif.shop', facebookData: '870', tiktokData: null, youtubeData: 'UC1' };
  await sql`truncate integrations, social_stats, social_posts, activity_log`;
  await sql`insert into integrations (provider, secret, meta, status) values ('signin:metricool', ${encrypt(JSON.stringify({ access: 'm-1', client: { id: 'c' } }))}, ${sql.json({ key: 'METRICOOL', token: 'https://ai.metricool.com/token', until: null })}, 'connected')`;
  await loadStoredKeys(true);
});
const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10), packed = (d: string) => d.replaceAll('-', '');

test('the accounts linked in Metricool are remembered, so a page does not wait for it', async () => {
  assert.deepEqual(await metricool.linked(), { instagram: 'seif.shop', facebook: '870', youtube: 'UC1' });
  asked = []; assert.deepEqual(await metricool.linked(), { instagram: 'seif.shop', facebook: '870', youtube: 'UC1' }); assert.equal(asked.length, 0);
  networks.tiktokData = 'seif'; await metricool.brand(); assert.equal((await metricool.linked()).tiktok, 'seif', 'a test or a new look brings the new one');
  await sql`update integrations set status = 'disconnected', secret = null`; assert.deepEqual(await metricool.linked(), {}, 'signed out');
});
test('when Metricool does not answer, a page opens without it', async () => { down = true; assert.deepEqual(await metricool.linked(), {}); });
test('followers and reach of every day come in, and a day without a number keeps the one it had', async () => {
  table = { IGEV: [['2405.0', '190.0', packed(day(2))], [null, '856.0', packed(day(1))], ['2400.0', '45.0', packed(day(3))]], FBEV: [['4.0', packed(day(1))]] };
  await sql`insert into social_stats (platform, date, followers) values ('instagram', ${day(1)}, 2407)`;
  const r = await syncSocial(agentActor('analytics')); assert.equal(r.instagram, 'ok'); assert.equal(r.facebook, 'ok'); assert.ok(!('tiktok' in r), 'not linked there');
  assert.deepEqual((await sql`select platform, to_char(date, 'YYYY-MM-DD') d, followers, reach from social_stats order by platform, date`).map((x) => ({ ...x })), [
    { platform: 'facebook', d: day(1), followers: 4, reach: null }, { platform: 'instagram', d: day(3), followers: 2400, reach: 45 }, { platform: 'instagram', d: day(2), followers: 2405, reach: 190 }, { platform: 'instagram', d: day(1), followers: 2407, reach: 856 }]);
});
test('reels and posts come in once, with the right time: Metricool writes it in UTC', async () => {
  table = {
    IGRE: [['r1', '20261211140430', 'How to land your first interview', 'https://www.instagram.com/reel/a/', '2057', '48', '5', '8', '13', '1571']], IGPO: [['p1', '20261029204641', 'How I built it', 'https://www.instagram.com/p/b/', '898', '31', '2'], ['r1', '20261211140430', 'the same reel', '', '1', '1', '1']],
    FBPO: [['f1', '20261029204636', 'How I built it', 'https://facebook.com/f1', '58', '3']], FBRE: [],
  };
  const r = await syncPosts(); assert.equal(r.instagram, '2 posts'); assert.equal(r.facebook, '1 posts'); await syncPosts();
  assert.deepEqual((await sql`select platform, external_id id, kind, posted_at, views::int, likes::int, comments::int, shares::int, saves::int, reach::int from social_posts order by posted_at desc, platform desc`).map((x) => ({ ...x, posted_at: x.posted_at.toISOString() })), [
    { platform: 'instagram', id: 'r1', kind: 'reel', posted_at: '2026-12-11T14:04:30.000Z', views: 2057, likes: 48, comments: 5, shares: 8, saves: 13, reach: 1571 },
    { platform: 'instagram', id: 'p1', kind: 'image', posted_at: '2026-10-29T20:46:41.000Z', views: 898, likes: 31, comments: 2, shares: null, saves: null, reach: null },
    { platform: 'facebook', id: 'f1', kind: 'post', posted_at: '2026-10-29T20:46:36.000Z', views: 58, likes: 3, comments: null, shares: null, saves: null, reach: null }]);
});
test('one network that fails does not stop the other, and says why', async () => {
  table = { FBEV: [['4.0', packed(day(1))]] }; await metricool.linked(); const real = globalThis.fetch;
  globalThis.fetch = (async (u: string, init: RequestInit = {}) => (String(init.body).includes('IGEV01') ? new Response('Your plan does not include this', { status: 402 }) : real(u, init))) as typeof fetch;
  try { const r = await syncSocial(agentActor('analytics')); assert.match(r.instagram, /plan does not include/); assert.equal(r.facebook, 'ok'); } finally { globalThis.fetch = real; }
});
