// Listening for the name on the computer itself: when the browser can, and what happens while it loads its pack.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownEar, patience } from '../src/lib/own-ear';

const wait = () => new Promise((r) => setTimeout(r, 5));
const browser = (state: string | Error, install: () => Promise<boolean> = async () => true) => {
  const did: unknown[] = [];
  return { did, available: async (o: unknown) => { did.push(o); if (state instanceof Error) throw state; return state; }, install: async (o: unknown) => { did.push('install'); void o; return install(); } };
};
test('a browser that has the pack listens on the computer, and is asked for English only', async () => {
  const b = browser('available');
  assert.equal(await ownEar(b, true, () => assert.fail('nothing was loaded')), true); assert.deepEqual(b.did, [{ langs: ['en-US'], processLocally: true }]);
});
test('while the pack is loading it listens the old way, and changes over when the pack is there', async () => {
  let ready = 0; const b = browser('downloadable');
  assert.equal(await ownEar(b, true, () => { ready++; }), false); await wait(); assert.equal(ready, 1); assert.deepEqual(b.did.filter((x) => x === 'install').length, 1);
});
test('the pack is loaded once, also when the listener starts again in the meantime', async () => {
  let done = (_: boolean) => {}, ready = 0; const b = browser('downloading', () => new Promise((r) => { done = r; }));
  await ownEar(b, true, () => { ready++; }); await ownEar(b, true, () => { ready++; });
  assert.equal(b.did.filter((x) => x === 'install').length, 1); done(true); await wait(); assert.equal(ready, 1, 'only the last one that asked is told');
});
test('without the pack, without this feature, or after an error it stays with the old way', async () => {
  const never = () => assert.fail('nothing is ready');
  for (const b of [{}, browser('unavailable'), browser(new Error('not allowed')), browser('downloadable', async () => false), browser('downloadable', async () => { throw new Error('no space'); })]) { assert.equal(await ownEar(b, true, never), false); await wait(); }
});
test('a browser that never finishes loading the pack, as Edge does, is not told to load it: that would fill the line for nothing', async () => {
  const b = browser('downloadable'); assert.equal(await ownEar(b, false, () => assert.fail('nothing was loaded')), false); await wait(); assert.ok(!b.did.includes('install'));
  assert.equal(await ownEar(browser('available'), false, () => {}), true, 'one that has it is used');
});
test('called four times while nobody talks, it rests for a minute; one real talk starts the count again', () => {
  const p = patience(), t = 1_000_000;
  assert.deepEqual([p(false, t), p(false, t), p(true, t), p(false, t), p(false, t), p(false, t)], [0, 0, 0, 0, 0, 0]); assert.equal(p(false, t), t + 60_000); assert.equal(p(false, t), 0, 'and then it counts from the start');
});
