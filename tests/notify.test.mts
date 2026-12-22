// Notifications, the news Seifo reads out, videos and social accounts. Private in-memory Postgres, fake web services, a clip made on the spot.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = 54395, home = mkdtempSync(join(tmpdir(), 'seifo-home-'));
Object.assign(process.env, { USERPROFILE: home, HOME: home, APP_URL: 'http://localhost:3000', DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'public', RESEND_API_KEY: 'r', OUTREACH_FROM: 'crm@example.test', TIKTOK_CLIENT_KEY: 'k', TIKTOK_CLIENT_SECRET: 's' });
delete process.env.VERCEL;
const { sql } = await import('../src/lib/db');
const { applySchema } = await import('../src/lib/apply-schema');
const { notify, addDevice, pushKey } = await import('../src/lib/notify');
const { news } = await import('../src/lib/news');
const { saveSetting, DEFAULTS } = await import('../src/lib/settings');
const { markClient } = await import('../src/lib/clients');
const { upsertLead } = await import('../src/lib/agents/leads');
const { encrypt, decrypt } = await import('../src/lib/crypto');
const { findTool, findVideos, pickVideo } = await import('../src/lib/media');
const { readAnalysis, watch, postFromVideo } = await import('../src/lib/agents/video');
const { publishPost } = await import('../src/lib/agents/content');
const { socialReport } = await import('../src/lib/agents/social');
const { runTool, toolsFor, confirmLabel } = await import('../src/lib/agents/tools');
const { authUrl, pieces, exchangeCode } = await import('../src/lib/integrations/tiktok');
const { isoSeconds } = await import('../src/lib/integrations/youtube');

let db: PGlite, server: PGLiteSocketServer;
const sent: { url: string; method: string; body: any; headers: Headers }[] = [];
let answer: (url: string, init: RequestInit) => Response | undefined = () => undefined;
const owner = { id: '', name: 'Seif Mohamed', email: 'o@example.test', role: 'owner' as const };
const settle = () => new Promise((r) => setTimeout(r, 300));

before(async () => {
  db = await PGlite.create();
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 5 });
  await server.start();
  await applySchema(sql, process.env.DATABASE_URL!);
  owner.id = (await sql`insert into users (email, name, password_hash, role) values ('o@example.test', 'Seif Mohamed', 'x', 'owner') returning id`)[0].id;
  globalThis.fetch = (async (u: string, init: RequestInit = {}) => {
    const body = typeof init.body === 'string' ? (() => { try { return JSON.parse(init.body as string); } catch { return init.body; } })() : init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : init.body;
    sent.push({ url: String(u), method: init.method ?? 'GET', body, headers: new Headers(init.headers) });
    return answer(String(u), init) ?? Response.json({ id: 'x' });
  }) as typeof fetch;
});
after(async () => { await sql.end(); await server.stop(); await db.close(); rmSync(home, { recursive: true, force: true }); });

test('a notification lands in the bell and in the owner\'s inbox, and each kind of email can be turned off', async () => {
  await notify({ kind: 'lead', title: 'New lead: Nile\nBcc: x@evil.test', body: 'Added by Seif', href: '/leads/1' });
  await settle();
  const mail = sent.find((s) => s.url.includes('resend.com'))!;
  assert.deepEqual(mail.body.to, ['o@example.test']);
  assert.equal(mail.body.subject, 'New lead: Nile Bcc: x@evil.test');
  assert.match(mail.body.text, /Open Seifo CRM on your computer/); // a localhost link would be useless on a phone
  assert.ok((await sql`select emailed_at from notifications`)[0].emailed_at);
  sent.length = 0;
  await saveSetting('notify', { ...DEFAULTS.notify, to: 'other@example.test', email: { ...DEFAULTS.notify.email, lead: false } });
  await notify({ kind: 'lead', title: 'Quiet' }); await notify({ kind: 'agent', title: 'Loud' });
  await settle();
  assert.deepEqual(sent.filter((s) => s.url.includes('resend')).map((s) => [s.body.to[0], s.body.subject]), [['other@example.test', 'Loud']]);
  assert.equal((await sql`select count(*)::int n from notifications`)[0].n, 3);
});

test('a failing email never breaks the work it is about', async () => {
  answer = (u) => (u.includes('resend') ? new Response('no', { status: 500 }) : undefined);
  await notify({ kind: 'client', title: 'New client: X', body: 'X' });
  await settle();
  answer = () => undefined;
  const [n] = await sql`select emailed_at from notifications where kind = 'client'`;
  assert.equal(n.emailed_at, null);
  await sql`delete from notifications`;
});

test('becoming a client is announced once', async () => {
  const { id } = await upsertLead({ name: 'Delta Cafe', source: 'manual' });
  await markClient(id); await markClient(id);
  assert.deepEqual((await sql`select title from notifications where kind = 'client'`).map((r) => r.title), ['New client: Delta Cafe']);
});

test('phones register with real push services only, and the key is made once and kept encrypted', async () => {
  const keys = { p256dh: 'a', auth: 'b' };
  await assert.rejects(addDevice(owner.id, { endpoint: 'http://127.0.0.1:3000/api/x', keys }), /unusable/);
  await assert.rejects(addDevice(owner.id, { endpoint: 'https://evil.test/fcm.googleapis.com/', keys }), /unusable/);
  await addDevice(owner.id, { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys });
  await addDevice(owner.id, { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys });
  assert.equal((await sql`select count(*)::int n from push_devices`)[0].n, 1);
  assert.equal(await pushKey(), await pushKey());
  const [r] = await sql`select secret, meta from integrations where provider = 'webpush'`;
  assert.ok(!JSON.stringify(r.meta).includes(decrypt(r.secret)));
  await sql`delete from push_devices`;
});

test('the news covers what is new and what needs the owner, in Arabic and English, and does not repeat itself', async () => {
  await sql`insert into users (email, name, role, status) values ('ali@example.test', 'Ali', 'sales', 'pending')`;
  await upsertLead({ name: 'Nile Dental', source: 'manual', email: 'n@example.test' });
  await sql`insert into notifications (kind, title) values ('agent', '30 new leads found')`;
  await sql`insert into followups (title, due_at) values ('Call Nile', now())`;
  const ar = await news(owner.name, 'ar-EG');
  for (const part of ['يا Seif', 'طالب access: Ali', '1 ليد جديد', 'Nile Dental', 'عميل جديد: Delta Cafe', '30 new leads found', '1 متابعة']) assert.ok(ar.text.includes(part), `${part} in ${ar.text}`);
  const later = await news(owner.name, 'en-US', new Date(ar.at));
  assert.match(later.text, /Ali is asking for access/); // still waiting, so still said
  assert.ok(!later.text.includes('Nile Dental') && !later.text.includes('30 new leads'), later.text);
  assert.match(later.text, /1 follow-up is due/);
  assert.equal((await runTool('get_news', {}, { ...owner, role: 'sales' })).ok, false);
});

test('a video is found by a loose name in the owner\'s folders only', () => {
  mkdirSync(join(home, 'Downloads', 'reels'), { recursive: true });
  const ff = findTool('ffmpeg');
  assert.ok(ff, 'ffmpeg is needed for this test');
  execFileSync(ff!, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=360x640:d=1', '-f', 'lavfi', '-i', 'color=c=blue:s=360x640:d=3', '-filter_complex', '[0][1]concat=n=2:v=1[v]', '-map', '[v]', '-pix_fmt', 'yuv420p', join(home, 'Downloads', 'reels', 'متجر_Shopify قبل-وبعد.mp4')]);
  assert.equal(findVideos('shopify وبعد').length, 1);
  assert.match(pickVideo('متجر shopify'), /reels/);
  assert.throws(() => pickVideo('not there'), /No video called/);
  assert.throws(() => pickVideo('C:\\Windows\\System32\\x.mp4'), /does not exist|Only Desktop/);
});

test('without an AI key a video still gets the technical check, and the owner is told', async () => {
  const path = pickVideo('shopify');
  const [v] = await sql`insert into videos (name, path) values ('shop.mp4', ${path}) returning id`;
  await watch(v.id, path, 'shop.mp4');
  const [r] = await sql`select status, analysis, facts from videos`;
  assert.equal(r.status, 'done');
  assert.equal(r.facts.width, 360); assert.equal(r.facts.firstCut, 1); assert.equal(r.facts.audio, false);
  assert.ok(r.analysis.checks.some((c: { text: string }) => c.text === 'No sound at all'));
  assert.match(r.analysis.note, /Connect Gemini in Connections/);
  assert.equal((await sql`select title from notifications where title like 'Your video%'`).length, 1);
});

test('Gemini gets the file, its answer is cleaned, and the copy at Google is deleted', async () => {
  process.env.GEMINI_API_KEY = 'g'; sent.length = 0;
  answer = (u, i) => u.includes('/upload/v1beta/files') ? new Response('{}', { headers: { 'x-goog-upload-url': 'https://up.example/1' } })
    : u === 'https://up.example/1' ? Response.json({ file: { name: 'files/1', uri: 'https://g/files/1', state: 'ACTIVE' } })
    : u.includes(':generateContent') ? Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ summary: 'متجر', score: 14, hook: { score: 6, what: 'w', better: 'b' }, fixes: [{ at: '0:02', problem: 'p', fix: 'f' }, { at: 1 }], captions: { instagram: 'كابشن', myspace: 'x' }, best_on: ['TikTok', 'myspace'], title: 'T' }) }] } }] })
    : i.method === 'DELETE' ? new Response('{}') : undefined;
  const [v] = await sql`select id, path from videos`;
  await watch(v.id, v.path, 'shop.mp4');
  answer = () => undefined; delete process.env.GEMINI_API_KEY;
  const { ai } = (await sql`select analysis from videos`)[0].analysis;
  assert.deepEqual([ai.score, ai.heard, ai.best_on, Object.keys(ai.captions), ai.fixes.length], [10, true, ['tiktok'], ['instagram'], 1]);
  assert.ok(sent.some((s) => s.method === 'DELETE' && s.url.endsWith('files/1')));
  assert.ok(sent.every((s) => !s.url.includes('key=')), 'the key never goes in an address');
  assert.throws(() => readAnalysis('sorry', 'x', false), /could not read/);
});

test('publishing a video: Instagram and YouTube go live, TikTok gets a draft, and a second press posts nothing twice', async () => {
  await sql`insert into integrations (provider, secret, meta, status) values ('meta', ${encrypt('t')}, ${sql.json({ pageId: 'p', igUserId: 'ig' })}, 'connected'), ('google', ${encrypt('r')}, ${sql.json({ email: 'a@b.c' })}, 'connected'),
    ('tiktok', ${encrypt(JSON.stringify({ access: 'a', refresh: 'r', until: Date.now() + 1e6 }))}, ${sql.json({ name: 'S' })}, 'connected')`;
  const [v] = await sql`select id from videos`;
  const id = await postFromVideo(v.id, ['instagram', 'youtube', 'tiktok'], 'Seif');
  await assert.rejects(publishPost(id, { type: 'user', name: 'x' }), /Only approved/);
  await sql`update posts set status = 'approved' where id = ${id}`;
  sent.length = 0;
  answer = (u) => u.includes('oauth2.googleapis') ? Response.json({ access_token: 'g' })
    : u.includes('/ig/media_publish') ? Response.json({ id: 'reel1' })
    : u.includes('/ig/media') ? Response.json({ id: 'box', uri: 'https://rupload.facebook.com/ig-api-upload/v/box' })
    : u.includes('rupload.facebook.com') ? Response.json({ success: true })
    : u.includes('fields=status_code') ? Response.json({ status_code: 'FINISHED' })
    : u.includes('/upload/youtube/') ? new Response('', { headers: { location: 'https://www.googleapis.com/up/1' } })
    : u.endsWith('/up/1') ? Response.json({ id: 'yt1', status: { privacyStatus: 'private' } })
    : u.includes('/inbox/video/init/') ? Response.json({ data: { publish_id: 'p1', upload_url: 'https://open-upload.tiktokapis.com/1' }, error: { code: 'ok' } })
    : u.includes('open-upload') ? new Response('', { status: 201 }) : undefined;
  const r = await publishPost(id, { type: 'user', name: 'Seif' });
  assert.equal(r.instagram, 'published:reel1');
  assert.match(r.youtube, /youtu\.be\/yt1 \(private/);
  assert.match(r.tiktok, /^sent to your TikTok inbox/);
  assert.equal((await sql`select status from posts where id = ${id}`)[0].status, 'approved'); // TikTok still needs a tap
  const before = sent.length;
  assert.deepEqual(await publishPost(id, { type: 'user', name: 'Seif' }), r);
  assert.equal(sent.length, before);
  assert.ok(confirmLabel('publish_video'));
  assert.ok(!toolsFor('content').some((t) => /_video$/.test(t.def.name)), 'files on the computer are for the owner only');
});

test('TikTok: PKCE on this computer, and big files are cut the way TikTok asks', async () => {
  const u = new URL(authUrl('s', 'verifier'));
  assert.match(u.searchParams.get('code_challenge')!, /^[0-9a-f]{64}$/);
  assert.deepEqual(pieces(50_000_123).map((p) => p.to - p.from), [1e7, 1e7, 1e7, 1e7, 10_000_123]);
  assert.equal(pieces(4_000_000).length, 1);
  answer = (x) => (x.includes('/oauth/token/') ? Response.json({ error: 'invalid_grant', error_description: 'Code expired' }) : undefined);
  await assert.rejects(exchangeCode('c', 'v'), /Code expired/);
  assert.equal(isoSeconds('PT1M5S'), 65);
});

test('the accounts report reads every account, and one broken account does not hide the others', async () => {
  answer = (u) => u.includes('oauth2.googleapis') ? Response.json({ access_token: 'g' })
    : u.includes('/ig/media') ? (u.includes('insights') ? new Response('no permission', { status: 400 }) : Response.json({ data: [{ id: 'i1', caption: 'c', media_type: 'IMAGE', timestamp: new Date().toISOString(), like_count: 5, comments_count: 1 }] }))
    : u.includes('/p/published_posts') ? new Response('expired', { status: 401 })
    : u.includes('/video/list/') ? Response.json({ data: { videos: Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, title: `v${i}`, create_time: Math.floor(Date.now() / 1000) - i * 86400, duration: i < 3 ? 12 : 50, view_count: i < 3 ? 1000 : 100, like_count: 1, comment_count: 0, share_count: 0 })), cursor: 0, has_more: false }, error: { code: 'ok' } })
    : u.includes('/youtube/v3/channels') ? Response.json({ items: [] }) : undefined;
  const r = await socialReport();
  assert.equal(r.synced.instagram, '1 posts'); assert.match(r.synced.facebook, /^failed: 401/); assert.equal(r.synced.youtube, '0 posts');
  const t = r.accounts.find((a) => a.platform === 'tiktok')!;
  assert.deepEqual([t.posts, t.typical, t.unit, t.length], [6, 550, 'views', 'up to 15 s']);
  assert.equal(r.accounts.find((a) => a.platform === 'instagram')!.unit, 'likes and comments');
});

test('impact.com: commissions are read in 45-day steps, never mixed between currencies, and links stay with joined programs', async () => {
  const { earnings, trackingLink, programs } = await import('../src/lib/integrations/impact');
  Object.assign(process.env, { IMPACT_ACCOUNT_SID: 'IRx', IMPACT_AUTH_TOKEN: 'tok' });
  sent.length = 0;
  const act = (Id: string, State: string, Payout: string, Currency: string) => ({ Id, CampaignName: 'Shopify', State, Payout, Currency, EventDate: '2026-12-01T10:00:00Z' });
  answer = (u) => u.includes('/Actions?') ? Response.json(u.includes('page2') ? { Actions: [act('3', 'APPROVED', '5.10', 'EUR')] } : { Actions: [act('1', 'APPROVED', '0.1', 'USD'), act('2', 'APPROVED', '0.2', 'USD'), act('4', 'REVERSED', '9', 'USD')], '@nextpageuri': '/Mediapartners/IRx/Actions?page2' })
    : u.endsWith('/Campaigns') ? Response.json({ Campaigns: [{ CampaignId: 1, CampaignName: 'Shopify', ContractStatus: 'Active', TrackingLink: 'https://shopify.pxf.io/c/1', AllowsDeeplinking: 'true' }, { CampaignId: 2, CampaignName: 'Old', ContractStatus: 'Expired' }], '@nextpageuri': 'https://evil.test/' })
    : u.includes('/TrackingLinks') ? Response.json({ TrackingURL: 'https://shopify.pxf.io/deep' }) : undefined;
  const e = await earnings(90);
  assert.deepEqual(e.totals, [{ state: 'approved', currency: 'USD', total: 0.3, count: 2 }, { state: 'reversed', currency: 'USD', total: 9, count: 1 }, { state: 'approved', currency: 'EUR', total: 5.1, count: 1 }]);
  const spans = sent.filter((s) => s.url.includes('StartDate')).map((s) => { const q = new URL(s.url).searchParams; return (Date.parse(q.get('EndDate')!) - Date.parse(q.get('StartDate')!)) / 86_400_000; });
  assert.deepEqual(spans, [45, 45]);
  assert.equal(sent[0].headers.get('authorization'), 'Basic ' + Buffer.from('IRx:tok').toString('base64'));
  assert.equal((await trackingLink('shop')).link, 'https://shopify.pxf.io/c/1');
  assert.equal((await trackingLink('Shopify', 'https://www.shopify.com/pricing')).link, 'https://shopify.pxf.io/deep');
  await assert.rejects(trackingLink('Old'), /No active program/);
  assert.ok(sent.every((s) => s.url.startsWith('https://api.impact.com/')), 'the token is only ever sent to impact.com');
  answer = () => new Response('no', { status: 401 });
  await assert.rejects(programs({ sid: 'a', token: 'b' }), /refused the Account SID/);
  answer = () => undefined;
});
