// The list of connectors: every one is free or has free credits every day or month, every one has its logo, and the old address still works.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54414;
for (const k of Object.keys(process.env)) if (/_(KEY|TOKEN|SECRET|SID)$|^(VERCEL|GOOGLE|PUBLIC_URL)/.test(k)) delete process.env[k];
Object.assign(process.env, { DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', APP_URL: 'http://localhost:3000', AUTH_SECRET: 'x'.repeat(40) });
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { connectorRows } = await import('../src/lib/connectors');
const { LOGOS } = await import('../src/lib/logos');
const { SERVICES } = await import('../src/lib/integrations/services');
let db: PGlite, server: PGLiteSocketServer;
before(async () => { db = await PGlite.create(); server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 5 }); await server.start(); await applySchema(sql, process.env.DATABASE_URL!); });
after(async () => { await sql.end(); await server.stop(); await db.close(); });

test('every connector says how it is free', async () => {
  for (const c of await connectorRows()) assert.match(c.free, c.id === 'bland' ? /^Paid by the minute/ : /^Free( |$)/, `${c.name}: ${c.free}`); // the owner asked for real phone calls, and the row says plainly that they cost money
});
test('nothing that costs money, or was only a trial, is left in the CRM', async () => {
  const gone = /hunter|postiz|windsor|etherscan|anthropic|claude code|chatgpt|openai key|instantly|zapier/i, names = (await connectorRows()).map((c) => `${c.id} ${c.name} ${c.detail} ${c.env}`).join('\n');
  assert.ok(!gone.test(names.replace(/In the place of Hunter/, '')), names.match(gone)?.[0]); assert.ok(!gone.test(Object.keys(SERVICES).join()));
});
test('every connector has a logo, and every logo is there', async () => {
  for (const c of await connectorRows()) assert.ok(LOGOS[c.id], `${c.id} has no logo`);
  for (const [id, file] of Object.entries(LOGOS)) if (file.includes('.')) assert.ok(existsSync(`public/logos/${file}`), `${id}: ${file}`);
});
test('Scrupp is the free finder of company emails that needs only a sign-in', async () => {
  const c = (await connectorRows()).find((x) => x.id === 'scrupp')!; assert.match(c.free, /every month/); assert.equal(c.signin?.id, 'scrupp'); assert.deepEqual(c.keys, []);
});
test('Instagram and Facebook that are linked in Metricool count as connected, and no developer app is asked for', async () => {
  const { encrypt } = await import('../src/lib/crypto'), { loadStoredKeys } = await import('../src/lib/stored-keys');
  await sql`insert into integrations (provider, secret, meta, status) values ('signin:metricool', ${encrypt('{}')}, ${sql.json({ key: 'METRICOOL', until: null, brand: '7', linked: { instagram: 'seif.shop', facebook: '870' } })}, 'connected')`; await loadStoredKeys(true);
  const rows = await connectorRows(), row = (id: string) => rows.find((c) => c.id === id)!;
  assert.equal(row('meta').configured, true); assert.match(row('meta').detail, /Metricool.*@seif\.shop.*Facebook/); assert.equal(rows.some((r) => r.id === 'tiktok'), false, 'TikTok is not a connector any more'); assert.match(row('metricool').detail, /Instagram, Facebook/);
  await sql`delete from integrations where provider = 'signin:metricool'`; await loadStoredKeys(true); assert.equal((await connectorRows()).find((c) => c.id === 'meta')!.configured, false);
});
test('Cal.com is only connected when bookings can really come', async () => {
  const row = async () => (await connectorRows()).find((c) => c.id === 'cal')!; process.env.CAL_WEBHOOK_SECRET = 'only-a-word';
  let c = await row(); assert.equal(c.configured, false, 'a saved secret alone brings nothing'); assert.equal(c.signin?.id, 'cal'); assert.match(c.detail, /Sign in/);
  await sql`insert into meetings (title, starts_at, source) values ('Call', now(), 'cal.com')`; c = await row(); assert.equal(c.configured, true, 'a booking arrived, so its webhook works');
  await sql`delete from meetings`; delete process.env.CAL_WEBHOOK_SECRET;
});
test('Cal.com takes no more registrations, so the CRM shows its card there', async () => {
  const { begin } = await import('../src/lib/integrations/signin'), old = globalThis.fetch, asked: string[] = [];
  globalThis.fetch = (async (u: string) => { asked.push(String(u)); return Response.json({ authorization_endpoint: 'https://mcp.cal.com/oauth/authorize', token_endpoint: 'https://mcp.cal.com/oauth/token', registration_endpoint: 'https://mcp.cal.com/oauth/register', token_endpoint_auth_methods_supported: ['none'] }); }) as typeof fetch;
  try {
    const { url } = await begin('cal', 'u1'); assert.deepEqual(asked, ['https://mcp.cal.com/.well-known/oauth-authorization-server']);
    assert.match(new URL(url).searchParams.get('client_id')!, /^https:\/\/.+\/oauth-client\.json$/); assert.equal(new URL(url).searchParams.get('scope'), 'PROFILE_READ BOOKING_READ EVENT_TYPE_READ');
  } finally { globalThis.fetch = old; }
});
test('the section is called Connectors everywhere, and links to the old address still work', async () => {
  const files = (readdirSync('src', { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)), bad = files.filter((f) => /\bConnections\b|settings\/connections/.test(readFileSync(`src/${f}`, 'utf8')));
  assert.deepEqual(bad, []); assert.ok(existsSync('src/app/(app)/settings/connectors/page.tsx'));
  const { default: config } = await import('../next.config.mjs'); assert.ok((await config.redirects()).some((r: { source: string; destination: string }) => r.source === '/settings/connections' && r.destination === '/settings/connectors'));
});
