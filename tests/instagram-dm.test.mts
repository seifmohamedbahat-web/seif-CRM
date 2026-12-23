import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

// A small pretend Graph API: it remembers what was sent to it.
const sent: { url: string; body: string }[] = [];
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const server = createServer((req, res) => {
  let body = ''; req.on('data', (d) => { body += d; }).on('end', () => {
    const url = req.url ?? '';
    if (req.method === 'POST') { sent.push({ url, body }); res.end(JSON.stringify({ message_id: 'm1', recipient_id: 'x' })); return; }
    res.setHeader('content-type', 'application/json');
    if (url.includes('/conversations')) res.end(JSON.stringify({ data: [
      { id: 't1', updated_time: hoursAgo(2), participants: { data: [{ id: 'ig-me', username: 'seif' }, { id: 'u1', username: 'Cafe_Nile' }] }, messages: { data: [{ message: 'how much?', from: { id: 'u1' }, created_time: hoursAgo(2) }] } },
      { id: 't2', updated_time: hoursAgo(50), participants: { data: [{ id: 'ig-me', username: 'seif' }, { id: 'u2', username: 'old_client' }] }, messages: { data: [{ message: 'thanks', from: { id: 'ig-me' }, created_time: hoursAgo(49) }, { message: 'ok', from: { id: 'u2' }, created_time: hoursAgo(50) }] } },
    ] }));
    else if (url.includes('/media')) res.end(JSON.stringify({ data: [{ id: 'p1', permalink: 'https://instagram.com/p/abc', comments: { data: [
      { id: 'c1', text: 'price?', username: 'buyer1', timestamp: hoursAgo(5) }, { id: 'c2', text: 'thanks', username: 'seif', timestamp: hoursAgo(4) }, { id: 'c3', text: 'old one', username: 'late', timestamp: hoursAgo(24 * 9) }] } }] }));
    else if (url.includes('fields=username')) res.end(JSON.stringify({ username: 'seif' }));
    else res.end('{}');
  });
});
await new Promise<void>((ok) => server.listen(0, ok));
process.env.META_GRAPH_BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
Object.assign(process.env, { META_ACCESS_TOKEN: 'tok', META_IG_USER_ID: 'ig-me', META_PAGE_ID: 'page1' });
const dm = await import('../src/lib/integrations/meta-dm');

test('threads say who wrote last and whether Instagram still lets us answer', async () => {
  const t = await dm.igInbox();
  assert.equal(t.length, 2);
  assert.deepEqual([t[0].username, t[0].open, t[0].lastFromMe, t[0].last], ['Cafe_Nile', true, false, 'how much?']);
  assert.deepEqual([t[1].username, t[1].open], ['old_client', false], 'the last message of the other person is older than 24 hours');
  assert.equal((await dm.openThreadFor('@cafe_nile'))?.userId, 'u1');
  assert.equal(await dm.openThreadFor('old_client'), null);
  assert.equal((await dm.openThreadFor('https://www.instagram.com/Cafe_Nile/'))?.userId, 'u1', 'a profile link works as a name');
});

test('comments of the owner himself are left out, and comments older than 7 days cannot be answered', async () => {
  const c = await dm.igComments();
  assert.deepEqual(c.map((x) => [x.username, x.open]), [['buyer1', true], ['late', false]]);
});

test('a message goes to the right person, or as a private answer to a comment', async () => {
  sent.length = 0;
  await dm.igSend({ userId: 'u1' }, 'مرحبا');
  await dm.igSend({ commentId: 'c1' }, 'hello');
  assert.match(sent[0].url, /\/page1\/messages\?access_token=tok/);
  assert.deepEqual(JSON.parse(sent[0].body), { recipient: { id: 'u1' }, message: { text: 'مرحبا' }, messaging_type: 'RESPONSE' });
  assert.deepEqual(JSON.parse(sent[1].body), { recipient: { comment_id: 'c1' }, message: { text: 'hello' } });
});

test('empty, too long and addressless messages never leave', async () => {
  sent.length = 0;
  await assert.rejects(dm.igSend({ userId: 'u1' }, '  '), /empty/);
  await assert.rejects(dm.igSend({ userId: 'u1' }, 'ا'.repeat(600)), /1000 bytes/);
  await assert.rejects(dm.igSend({}, 'hi'), /Who/);
  assert.equal(sent.length, 0);
});

test('the agent can search and read pages, but never a page inside the home network', async () => {
  const { readPage, webSearch } = await import('../src/lib/agents/web');
  await assert.rejects(readPage('http://127.0.0.1:3000/login'), /not a public website/);
  await assert.rejects(readPage('http://localhost/x'), /not a public website/);
  await assert.rejects(readPage('http://192.168.1.1/'), /not a public website/);
  await assert.rejects(webSearch('   '), /Search for what/);
  const { TOOLS, confirmLabel } = await import('../src/lib/agents/tools');
  const names = TOOLS.map((t) => t.def.name);
  for (const n of ['web_search', 'deep_search', 'read_web_page', 'look_at_image', 'find_skill', 'use_skill', 'instagram_inbox', 'instagram_send', 'instagram_send_outreach', 'mark_dm_sent', 'browser_search']) assert.ok(names.includes(n), n);
  assert.ok(confirmLabel('instagram_send', { to: 'x', text: 'hi' }), 'a person presses Confirm before anything is sent on Instagram');
  assert.ok(confirmLabel('instagram_send_outreach', { message_id: 'm' }));
});

test.after(() => { server.close(); });
