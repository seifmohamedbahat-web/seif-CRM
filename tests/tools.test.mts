import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badArgs, confirmLabel, runTool, toolsFor, TOOLS } from '../src/lib/agents/tools';
import { decrypt, encrypt } from '../src/lib/crypto';
import { isStorable } from '../src/lib/stored-keys';
import { readKeys } from '../src/lib/key-kinds';

test('tool arguments are checked before anything runs', () => {
  const def = TOOLS.find((t) => t.def.name === 'log_payment')!.def;
  assert.equal(badArgs(def, { lead: 'x', amount: 5 }), null);
  assert.match(badArgs(def, { lead: 'x', amount: '5' })!, /must be number/);
  assert.match(badArgs(def, { lead: 'x' })!, /Missing "amount"/); // a commission has no lead, so only the amount must be there
});
test('there is no Builder: nobody gets a tool that writes code, or opens pull requests, and the paid call to the owner waits for a yes', async () => {
  assert.deepEqual(TOOLS.map((t) => t.def.name).filter((n) => /^(site|client)_|claude|change_request|^computer_task$/.test(n)), []);
  const r = await runTool('site_publish', { change_request: '1', user_confirmed: true }, { id: '1', name: 'x', email: 'x', role: 'owner' });
  assert.deepEqual([r.ok, r.result], [false, 'Unknown tool site_publish']);
  const ask = { id: '1', name: 'x', email: 'x', role: 'owner' as const }; assert.equal((await runTool('call_me', { report: 'daily' }, ask)).ok, false); assert.match(confirmLabel('call_me', {})!, /\$0\.14/); assert.ok(!toolsFor('partner').some((t) => t.def.name === 'call_me'));
});
test('roles: a team member gets only the tools of the role', async () => {
  const names = toolsFor('client_builder').map((t) => t.def.name);
  assert.ok(names.includes('create_demo') && !names.some((n) => /^computer_|payment|profit|^post_to/.test(n)));
  const r = await runTool('get_profit', {}, { id: '1', name: 'x', email: 'x', role: 'client_builder' });
  assert.equal(r.ok, false);
  assert.match(String(r.result), /Forbidden/);
});
test('stored keys: encrypted, tamper-proof, and core secrets are off limits', () => {
  const e = encrypt('sk-test');
  assert.ok(!e.includes('sk-test'));
  assert.equal(decrypt(e), 'sk-test');
  assert.throws(() => decrypt(e.slice(0, -4) + 'AAAA'));
  for (const k of ['DATABASE_URL', 'AUTH_SECRET', 'CRON_SECRET', 'SETUP_TOKEN']) assert.equal(isStorable(k), false);
  assert.equal(isStorable('GEMINI_API_KEY'), true);
  // Services that cost money or are only a trial are gone, so an old key of theirs is never loaded again.
  for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'WINDSOR_API_KEY', 'POSTIZ_API_KEY', 'POSTIZ_URL', 'HUNTER_API_KEY', 'ETHERSCAN_API_KEY', 'GITHUB_TOKEN_CLIENTS']) assert.equal(isStorable(k), false, k);
});

test('a whole message with keys in it can be pasted: the words around them are ignored', () => {
  const x = 'x'.repeat(40), hex = 'a1'.repeat(24), eleven = 's' + 'k_' + hex, resend = 'r' + 'e_' + x, gemini = 'A' + 'Q.' + x, claude = 'sk-' + 'ant-api03-' + x;
  const said = `add this api key for eleven labs ${eleven}  . wait i will send the other one, resend api ${resend} . https://app.example.com/a?b=c setup also this. gemini api (${gemini}). claude api ${claude}`;
  assert.deepEqual(readKeys(said), { ELEVENLABS_API_KEY: eleven, RESEND_API_KEY: resend, GEMINI_API_KEY: gemini }); // the Claude key is not needed any more, and it does not stop the others
  assert.throws(() => readKeys('please connect all of them now'), /no key in this text/i);
});

test('the two values of impact.com are known by themselves, also with their labels around them', () => {
  const sid = 'IR' + 'a1B2'.repeat(8), token = 'q7W-' + 'e8R_'.repeat(7);
  assert.deepEqual(readKeys(`Account SID: ${sid}  Auth Token: ${token}`), { IMPACT_ACCOUNT_SID: sid, IMPACT_AUTH_TOKEN: token });
  assert.deepEqual(readKeys(`${token}\n${sid}`), { IMPACT_ACCOUNT_SID: sid, IMPACT_AUTH_TOKEN: token });
  assert.deepEqual(readKeys(sid), { IMPACT_ACCOUNT_SID: sid });
  assert.deepEqual(readKeys(`${sid} ${token} ${token}2`), { IMPACT_ACCOUNT_SID: sid }); // two candidates: not guessed
});

test('a key of a service that is not used any more says so, instead of "I cannot tell"', () => {
  const x = 'x1'.repeat(20);
  for (const [k, name] of [['sk-' + 'ant-api03-' + x, 'Claude'], ['sk-' + 'proj-' + x, 'ChatGPT'], ['gs' + 'k_' + x, 'Groq']]) assert.throws(() => readKeys(k), new RegExp(`${name} is not used`));
});

test('a pasted key finds its own service, and unknown ones are asked about', () => {
  // Made of pieces, so that no scanner takes them for real keys.
  const x = 'x'.repeat(40), hex = 'a1'.repeat(24), of = (k: string, s?: string) => Object.keys(readKeys(k, s)).join();
  const kinds: [string, string][] = [['AI' + 'za' + x, 'GEMINI_API_KEY'], ['A' + 'Q.' + x, 'GEMINI_API_KEY'], ['sk-' + 'or-v1-' + x, 'OPENROUTER_API_KEY'],
    ['apify' + '_api_' + x, 'APIFY_TOKEN'], ['r' + 'e_' + x, 'RESEND_API_KEY'], ['s' + 'k_' + hex, 'ELEVENLABS_API_KEY'], ['gh' + 'p_' + x, 'GITHUB_TOKEN_HQ'], ['sb' + 'p_' + hex, 'SUPABASE_ACCESS_TOKEN'], ['12-ab.apps.googleusercontent.com', 'GOOGLE_CLIENT_ID'], ['GOC' + 'SPX-' + x, 'GOOGLE_CLIENT_SECRET']];
  for (const [k, name] of kinds) assert.equal(of(` "${k}" `), name);
  assert.equal(of(`${kinds[1][0]}\n${kinds[3][0]}`), 'GEMINI_API_KEY,APIFY_TOKEN');
  assert.deepEqual(readKeys('APOLLO_API_KEY=abc DATABASE'.split(' ')[0]), { APOLLO_API_KEY: 'abc' });
  assert.throws(() => readKeys('plainrandomtext123'), /Choose it in the list/);
  assert.equal(of('plainrandomtext123', 'APOLLO_API_KEY'), 'APOLLO_API_KEY');
  assert.throws(() => readKeys('DATABASE_URL=postgres://x'), /cannot tell/); // core secrets can never be saved from here
  assert.throws(() => readKeys('plainrandomtext123', 'DATABASE_URL'), /cannot tell/);
  assert.throws(() => readKeys('  '), /Paste a key/);
});
