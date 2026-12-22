// Asking a second one when the first is slow. A line at home loses pieces now and then, and then one request takes five seconds while the next takes half of one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstAnswer } from '../src/lib/race';

const w = (ms: number) => new Promise((r) => setTimeout(r, ms));
const player = (log: string[]) => (name: string, ms: number, fails = false) => async () => { log.push(name); await w(ms); if (fails) throw new Error(`${name} failed`); return name; };

test('a quick first one is the only one that is asked', async () => {
  const log: string[] = [], p = player(log);
  assert.equal(await firstAnswer([p('a', 5), p('b', 5)], 40), 'a'); await w(60); assert.deepEqual(log, ['a']);
});
test('when the first is slow the second is asked too, and whoever answers first counts', async () => {
  let log: string[] = [], p = player(log);
  assert.equal(await firstAnswer([p('a', 200), p('b', 10), p('c', 10)], 30), 'b'); await w(60); assert.deepEqual(log, ['a', 'b'], 'nobody else is asked after that');
  log = []; p = player(log); assert.equal(await firstAnswer([p('a', 60), p('b', 200)], 30), 'a');
});
test('when one fails the next is asked at once, and when all fail the first reason is told', async () => {
  const log: string[] = [], p = player(log), t = performance.now();
  assert.equal(await firstAnswer([p('a', 5, true), p('b', 5)], 5000), 'b'); assert.ok(performance.now() - t < 1000);
  await assert.rejects(firstAnswer([p('a', 5, true), p('b', 1, true)], 5000), /a failed/);
});
