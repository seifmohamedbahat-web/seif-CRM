import { test } from 'node:test';
import assert from 'node:assert/strict';
import { steady } from '../src/lib/net';
const lost = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) });
const flaky = (fails: Error[], n = { calls: 0 }) => [n, (async () => { n.calls++; const e = fails.shift(); if (e) throw e; return new Response('ok'); }) as typeof fetch] as const;
test('a line that did not open is tried again, also for a request that sends something', async () => { const [n, f] = flaky([lost('UND_ERR_CONNECT_TIMEOUT'), lost('ENOTFOUND')]); assert.equal(await (await steady(f, 1)('https://api.test/calls', { method: 'POST', body: '{}' })).text(), 'ok'); assert.equal(n.calls, 3); });
test('a request that may have arrived is never sent twice', async () => { const [n, f] = flaky([lost('ECONNRESET')]); await assert.rejects(steady(f, 1)('https://api.test/calls', { method: 'POST', body: '{}' })); assert.equal(n.calls, 1); const [m, g] = flaky([lost('ECONNRESET')]); assert.equal((await steady(g, 1)('https://api.test/')).status, 200); assert.equal(m.calls, 2); });
test('after three tries it says what is wrong in plain words', async () => { const [n, f] = flaky([1, 2, 3, 4].map(() => lost('UND_ERR_CONNECT_TIMEOUT'))); await assert.rejects(steady(f, 1)('https://api.bland.ai/v1/me'), /api\.bland\.ai did not answer.*internet/); assert.equal(n.calls, 3); });
test('a stop by hand stops', async () => { const a = new AbortController(); a.abort(); const [n, f] = flaky([Object.assign(new Error('aborted'), { name: 'AbortError' })]); await assert.rejects(steady(f, 1)('https://api.test/', { signal: a.signal }), { name: 'AbortError' }); assert.equal(n.calls, 1); });
test('a database that did not answer at first is asked again; a real mistake is not', async () => {
  const { patient } = await import('../src/lib/net'); let n = 0; const late = () => Object.assign(new Error('x'), { code: 'CONNECT_TIMEOUT' });
  assert.equal(await patient(async () => { if (++n < 3) throw late(); return 'here'; }, 4, 1), 'here'); assert.equal(n, 3);
  n = 0; await assert.rejects(patient(async () => { n++; throw Object.assign(new Error('no such table'), { code: '42P01' }); }, 4, 1)); assert.equal(n, 1);
  n = 0; await assert.rejects(patient(async () => { n++; throw late(); }, 4, 1)); assert.equal(n, 4);
});
