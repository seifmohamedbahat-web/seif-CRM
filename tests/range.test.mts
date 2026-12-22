// The dates every page of numbers uses. Days are Cairo days, whatever clock the server has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buckets, change, rangeOf } from '../src/lib/range';

// 23:30 UTC on 21 December is already 22 December in Cairo.
const now = new Date('2026-12-21T23:30:00Z');
const r = (q: Parameters<typeof rangeOf>[0]) => { const x = rangeOf(q, '30', now); return [x.from, x.to, x.prev?.from ?? null, x.prev?.to ?? null, x.step]; };

test('the ready-made periods, each with the same number of days before it to compare with', () => {
  assert.deepEqual(r({ range: 'today' }), ['2026-12-22', '2026-12-22', '2026-12-21', '2026-12-21', 'day']);
  assert.deepEqual(r({ range: 'yesterday' }), ['2026-12-21', '2026-12-21', '2026-12-20', '2026-12-20', 'day']);
  assert.deepEqual(r({ range: '7' }), ['2026-12-16', '2026-12-22', '2026-12-09', '2026-12-15', 'day']);
  assert.deepEqual(r({}), ['2026-11-23', '2026-12-22', '2026-10-24', '2026-11-22', 'day']);
  assert.deepEqual(r({ range: '365' }), ['2025-12-23', '2026-12-22', '2024-12-23', '2025-12-22', 'month']);
  assert.deepEqual(r({ range: 'last-month' }), ['2026-11-01', '2026-11-30', '2026-10-01', '2026-10-31', 'day']);
  assert.deepEqual(r({ range: 'last-year' }), ['2025-01-01', '2025-12-31', '2024-01-01', '2024-12-31', 'month']);
  assert.deepEqual(r({ range: 'all' }), [null, null, null, null, 'month']);
});

test('a month or a year that is not over is compared with the same days of the one before', () => {
  assert.deepEqual(r({ range: 'month' }), ['2026-12-01', '2026-12-31', '2026-11-01', '2026-11-22', 'day']);
  assert.deepEqual(r({ range: 'year' }), ['2026-01-01', '2026-12-31', '2025-01-01', '2025-12-22', 'month']);
  const march = rangeOf({ range: 'month' }, '30', new Date('2027-03-31T10:00:00Z')); // February has no 31st
  assert.deepEqual([march.prev!.from, march.prev!.to], ['2027-02-01', '2027-02-28']);
});

test('after today: tomorrow and the next days, with nothing to compare', () => {
  assert.deepEqual(r({ range: 'tomorrow' }), ['2026-12-23', '2026-12-23', null, null, 'day']);
  assert.deepEqual(r({ range: 'next7' }), ['2026-12-23', '2026-12-29', null, null, 'day']);
  assert.deepEqual([rangeOf({ range: 'next30' }, '30', now).ahead, rangeOf({ range: 'month' }, '30', now).ahead], [true, false]);
});

test('any two dates, in either order; a bad date falls back instead of breaking the page', () => {
  assert.deepEqual(r({ from: '2026-05-10', to: '2026-05-01' }), ['2026-05-01', '2026-05-10', '2026-04-21', '2026-04-30', 'day']);
  assert.deepEqual(r({ from: '2026-12-20' }), ['2026-12-20', '2026-12-22', '2026-12-17', '2026-12-19', 'day']);
  assert.deepEqual(r({ from: '2026-01-01', to: '2026-04-30' }).at(-1), 'week');
  for (const bad of [{ from: '2026-13-45', to: '2026-01-01' }, { from: "2026-01-01' or 1=1" }, { range: 'x' }, { range: '__proto__' }]) assert.deepEqual(r(bad), r({}), JSON.stringify(bad));
  assert.equal(rangeOf({ from: '2026-05-01', to: '2026-05-10' }, '30', now).label, '1 May 2026 to 10 May 2026');
});

test('a chart has a place for every day, week or month, also the empty ones', () => {
  assert.deepEqual(buckets(rangeOf({ range: '7' }, '30', now)).map((b) => b.key), ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22']);
  assert.deepEqual(buckets(rangeOf({ from: '2026-01-01', to: '2026-02-20' }, '30', now)).slice(0, 3).map((b) => [b.key, b.label]), [['2025-12-29', '29 Dec'], ['2026-01-05', '5 Jan'], ['2026-01-12', '12 Jan']]); // weeks start on Monday, as in the database
  const all = buckets(rangeOf({ range: 'all' }, '30', now), '2026-10-05');
  assert.deepEqual(all.map((b) => b.key), ['2026-10-01', '2026-11-01', '2026-12-01']);
  assert.deepEqual(buckets(rangeOf({ range: 'all' }, '30', now)), []);
});

test('the change is a percentage only when there is something to compare with', () => {
  assert.deepEqual([change(150, 100), change(50, 100), change(5, 0), change(0, 0), change(100, 100)], [50, -50, null, null, 0]);
});
