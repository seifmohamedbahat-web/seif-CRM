import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badArgs, resolveEdits, runTool, toolsFor, TOOLS } from '../src/lib/agents/tools';
import { decrypt, encrypt } from '../src/lib/crypto';
import { isStorable } from '../src/lib/stored-keys';

const repo: Record<string, string> = { 'a.ts': 'const x = 1;\nconst y = 1;\n' };
const read = async (p: string) => repo[p] ?? null;

test('edits keep the rest of the file and treat $ literally', async () => {
  const [c] = await resolveEdits([{ path: 'a.ts', edits: [{ find: 'x = 1', replace: "x = '$&'" }] }], read);
  assert.equal(c.content, "const x = '$&';\nconst y = 1;\n");
});
test('edits that could damage a file are refused', async () => {
  await assert.rejects(resolveEdits([{ path: 'a.ts', edits: [{ find: '= 1', replace: '' }] }], read), /2 times/);
  await assert.rejects(resolveEdits([{ path: 'a.ts', edits: [{ find: 'zzz', replace: '' }] }], read), /0 times/);
  await assert.rejects(resolveEdits([{ path: 'a.ts', content: 'short' }], read), /already exists/);
  await assert.rejects(resolveEdits([{ path: 'a.ts' }], read), /give edits/);
  await assert.rejects(resolveEdits([{ path: 'nope', delete: true }], read), /does not exist/);
});
test('tool arguments are checked before anything runs', () => {
  const def = TOOLS.find((t) => t.def.name === 'log_payment')!.def;
  assert.equal(badArgs(def, { lead: 'x', amount: 5 }), null);
  assert.match(badArgs(def, { lead: 'x', amount: '5' })!, /must be number/);
  assert.match(badArgs(def, { amount: 5 })!, /Missing "lead"/);
});
test('roles: client builders never reach the main site', async () => {
  const names = toolsFor('client_builder').map((t) => t.def.name);
  assert.ok(names.includes('client_propose_changes') && !names.some((n) => n.startsWith('site_')));
  const r = await runTool('site_publish', { change_request: '1', user_confirmed: true }, { id: '1', name: 'x', email: 'x', role: 'client_builder' });
  assert.equal(r.ok, false);
  assert.match(String(r.result), /Forbidden/);
});
test('stored keys: encrypted, tamper-proof, and core secrets are off limits', () => {
  const e = encrypt('sk-test');
  assert.ok(!e.includes('sk-test'));
  assert.equal(decrypt(e), 'sk-test');
  assert.throws(() => decrypt(e.slice(0, -4) + 'AAAA'));
  for (const k of ['DATABASE_URL', 'AUTH_SECRET', 'CRON_SECRET', 'SETUP_TOKEN']) assert.equal(isStorable(k), false);
  assert.equal(isStorable('ANTHROPIC_API_KEY'), true);
});
