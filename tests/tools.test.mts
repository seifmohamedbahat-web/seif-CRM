import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badArgs, resolveEdits, runTool, toolsFor, TOOLS } from '../src/lib/agents/tools';
import { decrypt, encrypt } from '../src/lib/crypto';
import { isStorable } from '../src/lib/stored-keys';
import { readKeys } from '../src/lib/key-kinds';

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

test('a whole message with keys in it can be pasted: the words around them are ignored', () => {
  const x = 'x'.repeat(40), hex = 'a1'.repeat(24), eleven = 's' + 'k_' + hex, resend = 'r' + 'e_' + x, gemini = 'A' + 'Q.' + x, bland = 'or' + 'g_' + hex + hex;
  const said = `add this api key for eleven labs ${eleven}  . wait i will send the bland api, resend api ${resend} . https://app.example.com/a?b=c setup also this. gemini api (${gemini}). bland api ${bland}`;
  assert.deepEqual(readKeys(said), { ELEVENLABS_API_KEY: eleven, RESEND_API_KEY: resend, GEMINI_API_KEY: gemini, BLAND_API_KEY: bland });
  assert.throws(() => readKeys('please connect all of them now'), /no key in this text/i);
});

test('a pasted key finds its own service, and unknown ones are asked about', () => {
  // Made of pieces, so that no scanner takes them for real keys.
  const x = 'x'.repeat(40), hex = 'a1'.repeat(24), of = (k: string, s?: string) => Object.keys(readKeys(k, s)).join();
  const kinds: [string, string][] = [['sk-' + 'ant-api03-' + x, 'ANTHROPIC_API_KEY'], ['AI' + 'za' + x, 'GEMINI_API_KEY'], ['A' + 'Q.' + x, 'GEMINI_API_KEY'], ['sk-' + 'or-v1-' + x, 'OPENROUTER_API_KEY'], ['sk-' + 'proj-' + x, 'OPENAI_API_KEY'],
    ['gs' + 'k_' + x, 'GROQ_API_KEY'], ['apify' + '_api_' + x, 'APIFY_TOKEN'], ['r' + 'e_' + x, 'RESEND_API_KEY'], ['s' + 'k_' + hex, 'ELEVENLABS_API_KEY'], ['gh' + 'p_' + x, 'GITHUB_TOKEN_HQ'], ['sb' + 'p_' + hex, 'SUPABASE_ACCESS_TOKEN'], ['12-ab.apps.googleusercontent.com', 'GOOGLE_CLIENT_ID'], ['GOC' + 'SPX-' + x, 'GOOGLE_CLIENT_SECRET']];
  for (const [k, name] of kinds) assert.equal(of(` "${k}" `), name);
  assert.equal(of(`${kinds[1][0]}\n${kinds[6][0]}`), 'GEMINI_API_KEY,APIFY_TOKEN');
  assert.deepEqual(readKeys('APOLLO_API_KEY=abc DATABASE'.split(' ')[0]), { APOLLO_API_KEY: 'abc' });
  assert.throws(() => readKeys('plainrandomtext123'), /Choose it in the list/);
  assert.equal(of('plainrandomtext123', 'APOLLO_API_KEY'), 'APOLLO_API_KEY');
  assert.throws(() => readKeys('DATABASE_URL=postgres://x'), /cannot tell/); // core secrets can never be saved from here
  assert.throws(() => readKeys('plainrandomtext123', 'DATABASE_URL'), /cannot tell/);
  assert.throws(() => readKeys('  '), /Paste a key/);
});
