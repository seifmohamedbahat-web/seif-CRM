// Seifo that listens while the app is closed, opens a page when asked, and downloads a video. No window is opened and nothing is downloaded here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addressOf, alwaysOn, readAsk, setAlways } from '../src/lib/app-window';
import { videoArgs, whatToLoad } from '../src/lib/downloads';
import { confirmLabel, runTool, toolsFor } from '../src/lib/agents/tools';

test('the running app understands what another program asks it, and nothing else', () => {
  assert.deepEqual(readAsk(''), { do: 'open', path: '/dashboard' }); assert.deepEqual(readAsk('open /finances\n'), { do: 'open', path: '/finances' }); assert.deepEqual(readAsk('open /leads?status=new'), { do: 'open', path: '/leads?status=new' });
  assert.deepEqual(readAsk('stop'), { do: 'stop' }); assert.deepEqual(readAsk('bar on'), { do: 'bar', on: true }); assert.deepEqual(readAsk('bar off'), { do: 'bar', on: false });
  for (const bad of ['open //evil.com', 'open https://evil.com', 'open /a"b', 'open /a b', 'open \\\\server', 'format c:']) assert.deepEqual(readAsk(bad), { do: 'open', path: '/dashboard' }, bad);
});
test('the key stays behind the #, so it is never sent to a server', () => { const u = new URL(addressOf('http://localhost:3000', 'KEY', '/bar')); assert.equal(u.pathname, '/window.html'); assert.equal(u.search, ''); assert.equal(u.hash, '#KEY|/bar'); });
test('Seifo listens all the time until it is turned off, and remembers that', () => {
  const dir = mkdtempSync(join(tmpdir(), 'always-')); assert.equal(alwaysOn(dir), true); setAlways(false, dir); assert.equal(alwaysOn(dir), false); setAlways(true, dir); assert.equal(alwaysOn(dir), true); setAlways(true, dir);
});
test('a page can be opened by its name, and only one that this role may see', async () => {
  const u = (role: 'owner' | 'sales') => ({ id: '1', name: 'x', email: 'x', role });
  assert.deepEqual((await runTool('open_page', { page: 'finances' }, u('owner'))).result, { open_page: '/finances' }); assert.equal((await runTool('open_page', { page: 'finances' }, u('sales'))).ok, false); assert.equal((await runTool('open_page', { page: 'outreach' }, u('sales'))).ok, true);
});
test('a video: an address or words to look for, never an address inside this network', () => {
  assert.equal(whatToLoad('https://www.youtube.com/watch?v=abc&t=4'), 'https://www.youtube.com/watch?v=abc&t=4'); assert.equal(whatToLoad('how to center a div'), 'ytsearch1:how to center a div');
  for (const bad of ['http://localhost:3000/x', 'https://192.168.1.1/a', 'http://127.0.0.1', 'file:///c:/x', 'https://10.0.0.4/x', 'http://[::1]/']) assert.throws(() => whatToLoad(bad), /address/i, bad); assert.throws(() => whatToLoad('  '), /which/i);
});
test('what is given can never become an option of the downloader', () => {
  const a = videoArgs('ytsearch1:--exec calc', 'C:\\Users\\x\\Downloads', false); assert.equal(a.at(-2), '--'); assert.equal(a.at(-1), 'ytsearch1:--exec calc'); assert.ok(a.includes('--ignore-config') && a.includes('--no-playlist')); assert.ok(a.some((x) => x.includes('1080'))); assert.ok(videoArgs('x', 'd', true).includes('-x'), 'only the sound');
});
test('downloading is only for the owner on the laptop, and an unknown website waits for a yes', () => {
  assert.ok(toolsFor('owner').some((t) => t.def.name === 'download_video')); assert.ok(!toolsFor('partner').some((t) => t.def.name === 'download_video'));
  assert.equal(confirmLabel('download_video', { video: 'https://youtu.be/abc' }), null); assert.match(confirmLabel('download_video', { video: 'https://strange.example/x.mp4' })!, /strange\.example/);
});
test('the bar comes back where the owner put it, and in the middle when nothing usable is kept', async () => {
  const { barPlace, keepBarPlace } = await import('../src/lib/app-window'), { mkdtempSync, writeFileSync } = await import('node:fs'), { tmpdir } = await import('node:os'), { join } = await import('node:path'), dir = mkdtempSync(join(tmpdir(), 'bar-'));
  assert.deepEqual(barPlace(dir), {}); keepBarPlace({ x: 1200.4, y: -8 }, dir); assert.deepEqual(barPlace(dir), { x: 1200, y: -8 });
  writeFileSync(join(dir, 'bar-place.json'), '{"x":"left"}'); assert.deepEqual(barPlace(dir), {}); writeFileSync(join(dir, 'bar-place.json'), 'broken'); assert.deepEqual(barPlace(dir), {});
});
