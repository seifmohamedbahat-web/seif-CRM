// The content part of the daily, weekly and monthly report. The database is real and in memory (port 54425), the AI is played.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
const url = 'postgres://postgres:postgres@127.0.0.1:54425/postgres';
Object.assign(process.env, { DATABASE_URL: url, DATABASE_POOL_MAX: '1', DATABASE_SCHEMA: 'crm', AUTH_SECRET: 'x'.repeat(40), GEMINI_API_KEY: 'k', APP_URL: 'https://crm.example.test' });
const db = await PGlite.create(); await db.exec('create schema crm; set search_path to crm;');
const server = new PGLiteSocketServer({ db, port: 54425, host: '127.0.0.1' }); await server.start();
const { sql } = await import('../src/lib/db'); await (await import('../src/lib/apply-schema')).applySchema(sql, url);
const { contentPart, contentText, contentSpoken } = await import('../src/lib/content-report');
const { writeReport, spokenReport } = await import('../src/lib/reports'), { rangeOf, cairoToday } = await import('../src/lib/range');
after(async () => { await sql.end({ timeout: 1 }); await server.stop(); await db.close(); });
globalThis.fetch = (async () => new Response('{}', { status: 500 })) as typeof fetch; // the AI is away: the report must still carry the content part

const ago = (d: number) => new Date(Date.now() - d * 864e5);
const post = (id: string, title: string, days: number, views: number, likes: number) => sql`insert into social_posts (platform, external_id, title, kind, posted_at, views, likes, comments, shares, saves) values ('instagram', ${id}, ${title}, 'reel', ${ago(days)}, ${views}, ${likes}, 1, 0, 0)`;

test('the report says how the newest video did and what to improve, with no AI at all', async () => {
  for (const [i, v] of [3000, 2800, 2600, 3200].entries()) await post(`old${i}`, `Old reel ${i}`, 20 + i, v, 80);
  await post('best', 'Best reel of the week', 3, 9000, 300);
  await post('new', 'Newest reel about prices', 1, 400, 10);
  await sql`update social_posts set watch = ${sql.json({ status: 'done', at: new Date().toISOString(), summary: 'شاب بيشرح التسعير', score: 4, good: ['موضوع مفيد'], bad: ['الصوت ضعيف'], hook: { score: 3, what: 'بداية بطيئة', better: 'ابدأ بالسؤال' }, improve: ['ابدأ بالنتيجة في أول ثانيتين'] } as never)} where external_id = 'new'`;
  const c = await contentPart(rangeOf({ range: '7' }));
  assert.equal(c.posts, 2);
  assert.equal(c.latest?.title, 'Newest reel about prices');
  assert.ok(c.latest!.ratio < 0.6, 'against the usual of its own account it is weak');
  assert.equal(c.best?.title, 'Best reel of the week');
  assert.equal(c.weakest?.title, 'Newest reel about prices');
  assert.equal(c.improve[0], 'ابدأ بالنتيجة في أول ثانيتين', 'what Seifo saw in the video comes first');
  const text = contentText(c, 'الأسبوع ده');
  for (const part of ['Newest reel about prices', 'آخر فيديو', 'محتاج يتحسن', 'ابدأ بالنتيجة', 'الصوت ضعيف', 'بداية بطيئة']) assert.ok(text.includes(part), part);
  assert.match(contentSpoken(c), /Newest reel about prices.*ابدأ بالنتيجة/);
});

test('the weekly report and the call of the morning both carry it', async () => {
  const r = await writeReport('weekly', cairoToday());
  assert.match(r.report, /الكونتنت الأسبوع ده/); assert.match(r.report, /Newest reel about prices/);
  assert.match(r.spoken, /Newest reel about prices/);
  assert.match(r.plan[0], /حسّن في الكونتنت/);
  assert.match((await spokenReport('daily')) ?? '', /Newest reel about prices/);
  const m = await writeReport('monthly', cairoToday());
  assert.match(m.report, /الكونتنت الشهر ده/);
});

test('without any post the report says so instead of inventing', async () => {
  await sql`delete from social_posts`;
  const c = await contentPart(rangeOf({ range: '7' }));
  assert.equal(c.latest, null);
  assert.match(contentText(c, 'الأسبوع ده'), /مفيش بوستات/);
  assert.equal(contentSpoken(c), '');
});
