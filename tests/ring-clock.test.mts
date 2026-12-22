import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cairoClock, ringDue } from '../src/lib/ring-clock';
const r = { daily: '08:00', weekly: '23:00', monthly: '22:00' }, never = () => null, at = (iso: string) => cairoClock(new Date(iso));
test('the CRM rings at 8 every day, on Thursday at 23 and on day 1 at 22, each once', () => {
  assert.equal(ringDue(r, at('2026-12-23T06:01:00Z'), never), 'daily'); assert.equal(ringDue(r, at('2026-12-23T05:59:00Z'), never), null); assert.equal(ringDue(r, at('2026-12-23T06:01:00Z'), () => '2026-12-23'), null);
  assert.equal(ringDue(r, at('2026-12-24T21:05:00Z'), never), 'weekly'); assert.equal(ringDue(r, at('2026-12-23T21:05:00Z'), never), null); assert.equal(ringDue(r, at('2027-01-01T20:05:00Z'), never), 'monthly'); assert.equal(ringDue({ ...r, daily: null }, at('2026-12-23T06:01:00Z'), never), null);
});
