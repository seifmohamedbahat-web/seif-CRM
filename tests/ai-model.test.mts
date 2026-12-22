// One free AI (Gemini) does every job. A fake Google answers here, so nothing leaves this computer.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyOf } from './unpack';
import { aiNote, aiNow, aiReady, askJson, chat, hear, MODEL, restingWhy, SPARE, wakeAll } from '../src/lib/llm';

type Body = Record<string, any>;
const real = globalThis.fetch;
let asked: { host: string; model: string; body: Body; limited: boolean; packed: boolean }[] = [];
/** What each model answers. A function may also throw, as a lost connection does. */
let reply: Record<string, () => Response> = {};
const say = (content: string, extra: Body = {}) => Response.json({ choices: [{ message: { content, ...extra } }] });
const refuse = (status: number, message: string) => Response.json([{ error: { code: status, message } }], { status });
const busy = () => refuse(503, 'This model is currently experiencing high demand.');
const usedUp = () => refuse(429, 'You exceeded your current quota. quotaId: GenerateRequestsPerDayPerProjectPerModel-FreeTier');

beforeEach(() => {
  for (const k of Object.keys(process.env)) if (/^(ANTHROPIC|GEMINI|OPENAI|GROQ|OPENROUTER|LLM)_/.test(k)) delete process.env[k];
  process.env.GEMINI_API_KEY = 'g';
  asked = []; reply = {}; wakeAll();
  globalThis.fetch = (async (u: string, i: RequestInit) => {
    const url = String(u), body = JSON.parse(bodyOf(i)) as Body, model = body.model ?? /models\/([^:]+):/.exec(url)?.[1];
    asked.push({ host: new URL(url).host, model, body, limited: !!i.signal, packed: new Headers(i.headers).get('content-encoding') === 'gzip' });
    return (reply[model] ?? (() => say('ok')))();
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = real; });
const ask = (tier: 'fast' | 'smart' | 'chat' = 'smart') => chat({ messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'hi' }], tier });

test('the same model does every job, and only thinks longer for writing', async () => {
  for (const tier of ['fast', 'chat', 'smart'] as const) assert.equal((await ask(tier)).text, 'ok');
  assert.deepEqual(asked.map((a) => [a.host, a.model, a.body.reasoning_effort]), [
    ['generativelanguage.googleapis.com', MODEL, 'low'], ['generativelanguage.googleapis.com', MODEL, 'low'], ['generativelanguage.googleapis.com', MODEL, 'high']]);
  assert.ok(asked.every((a) => a.limited)); // without a time limit a slow answer would hold the work up for minutes
  assert.deepEqual(aiNow(), { provider: 'gemini', model: MODEL });
});

test('a big question is packed on its way to Google, so a slow line at home does not have to carry it all', async () => {
  const tools = [{ name: 'crm_overview', description: 'x'.repeat(9000), parameters: { type: 'object', properties: {} } }], big = () => chat({ messages: [{ role: 'user', content: 'hi' }], tools });
  await big(); assert.equal(asked[0].packed, true); assert.equal(asked[0].body.tools[0].function.description.length, 9000);
  await ask(); assert.equal(asked[1].packed, false, 'a short one goes as it is');
  delete process.env.GEMINI_API_KEY; process.env.OPENROUTER_API_KEY = 'o'; await big(); assert.equal(asked[2].packed, false, 'OpenRouter does not promise to unpack');
});

test('Claude and ChatGPT are never asked, also when their old keys and choices are still around', async () => {
  Object.assign(process.env, { ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'o', GROQ_API_KEY: 'q', LLM_MODEL_SMART: 'claude-opus' });
  (globalThis as Body).__aiChoices = { chat: 'anthropic:claude-sonnet-5-6', writing: 'openai:gpt', fast: 'claude_code:haiku' };
  for (const tier of ['fast', 'chat', 'smart'] as const) await ask(tier);
  assert.deepEqual([...new Set(asked.map((a) => `${a.host} ${a.model}`))], [`generativelanguage.googleapis.com ${MODEL}`]);
  delete process.env.GEMINI_API_KEY; asked = [];
  assert.equal(aiReady(), false);
  await assert.rejects(ask(), /Connect Gemini/);
  assert.equal(asked.length, 0);
  delete (globalThis as Body).__aiChoices;
});

test('a busy model hands over at once to the spare one of the same key, and is asked again later', async () => {
  reply[MODEL] = busy;
  const r = await ask();
  assert.deepEqual([r.text, r.model], ['ok', SPARE]);
  assert.deepEqual(asked.map((a) => a.model), [MODEL, SPARE]); // no waiting and trying again while another one is free
  assert.equal(restingWhy('gemini'), null); // the account itself is fine
  assert.match(aiNote()!, new RegExp(`busy.+${SPARE}`)); // the pages say so
  await ask();
  assert.deepEqual(asked.map((a) => a.model), [MODEL, SPARE, SPARE]);
  wakeAll(); reply = {};
  assert.equal((await ask()).model, MODEL);
  assert.equal(aiNote(), null);
});

test('when the free answers of the day are used up, the free models of OpenRouter take over', async () => {
  process.env.OPENROUTER_API_KEY = 'r';
  for (const m of [MODEL, SPARE, 'gemini-flash-lite-latest']) reply[m] = usedUp;
  const r = await ask();
  assert.deepEqual([r.provider, r.model], ['openrouter', 'openrouter/free']);
  assert.equal('reasoning_effort' in asked.at(-1)!.body, false); // only Gemini knows this one
  assert.match(restingWhy('gemini', MODEL)!, /free answers of today are used up/i);
});

test('a refused key is said in plain words, and the other models of that key are not tried', async () => {
  reply[MODEL] = () => refuse(400, 'API key not valid. Please pass a valid API key.');
  await assert.rejects(ask(), /API key/);
  assert.equal(asked.length, 1);
});

test('everyone rests after a lost connection, and is still asked again', async () => {
  for (const m of [MODEL, SPARE, 'gemini-flash-lite-latest']) reply[m] = () => { throw new TypeError('fetch failed'); };
  await assert.rejects(ask(), /fetch failed/i);
  reply = {};
  assert.equal((await ask()).text, 'ok');
});

test('one odd request is no reason to rest', async () => {
  let n = 0; reply[MODEL] = () => (n++ ? say('fine') : refuse(400, 'Invalid value at messages'));
  await ask(); await ask();
  assert.deepEqual(asked.map((a) => a.model), [MODEL, SPARE, MODEL]);
});

test('a tool step goes back to the model exactly as it wrote it, with its hidden thinking', async () => {
  const tools = [{ name: 'look', description: 'd', parameters: { type: 'object', properties: {} } }];
  const call = { id: 'c1', type: 'function', extra_content: { google: { thought_signature: 'sig' } }, function: { name: 'look', arguments: '{"a":1}' } };
  reply[MODEL] = () => say('', { tool_calls: [call] });
  const first = await chat({ messages: [{ role: 'user', content: 'q' }], tools, tier: 'chat' });
  assert.deepEqual(first.toolCalls, [{ id: 'c1', name: 'look', args: { a: 1 } }]);
  reply = {};
  await chat({ messages: [{ role: 'user', content: 'q' }, { role: 'assistant', content: first.text, toolCalls: first.toolCalls, raw: first.raw }, { role: 'tool', toolCallId: 'c1', toolName: 'look', content: '1' }], tools, tier: 'chat' });
  assert.deepEqual(asked.at(-1)!.body.messages[1].tool_calls, [call]);
  assert.deepEqual(asked.at(-1)!.body.messages[2], { role: 'tool', tool_call_id: 'c1', content: '1' });
});

test('JSON answers are read also when words are around them, and a failure gives null', async () => {
  reply[MODEL] = () => say('Here it is: {"a":1} done');
  assert.deepEqual(await askJson('s', 'u'), { a: 1 });
  reply[MODEL] = () => say('no json');
  assert.equal(await askJson('s', 'u'), null);
  delete process.env.GEMINI_API_KEY;
  assert.equal(await askJson('s', 'u'), null);
});

test('speech is written down in its own language by Google\'s hearing model, and the one model stands in for it', async () => {
  const heard = (t: string) => () => Response.json({ candidates: [{ content: { parts: [{ text: ` ${t}\n` }] } }] });
  reply['gemini-transcribe-1'] = heard('يا سيفو افتح Chrome');
  assert.equal(await hear(Buffer.from('sound'), 'audio/webm'), 'يا سيفو افتح Chrome');
  assert.deepEqual(asked[0].body.contents[0].parts[0], { inlineData: { mimeType: 'audio/webm', data: Buffer.from('sound').toString('base64') } });
  reply['gemini-transcribe-1'] = usedUp; reply[MODEL] = heard('open Chrome');
  assert.equal(await hear(Buffer.from('sound'), 'audio/webm'), 'open Chrome');
});

test('sending and publishing wait for a person', async () => {
  const { confirmLabel, TOOLS } = await import('../src/lib/agents/tools');
  for (const t of TOOLS) if ('user_confirmed' in (t.def.parameters as Body).properties) assert.ok(confirmLabel(t.def.name), t.def.name);
});

test('history always starts on a user message', async () => {
  const { recent } = await import('../src/lib/agents/chat');
  const h = Array.from({ length: 9 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: String(i) }) as const);
  assert.equal(recent([...h], 4)[0].role, 'user');
});

test('the chat and the voice do not wait for a slow answer: the spare is asked too, and the first answer counts', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const soon = () => new Promise((ok) => setImmediate(ok));
  let late: (r: Response) => void = () => {};
  const slow = () => new Promise<Response>((ok) => { late = ok; }) as unknown as Response;
  reply[MODEL] = slow; reply[SPARE] = () => say('from the spare');
  const spoken = ask('chat'); await soon();
  assert.deepEqual(asked.map((a) => a.model), [MODEL]);
  t.mock.timers.tick(3000);
  assert.deepEqual([(await spoken).text, asked.length], ['from the spare', 2]);
  late(say('too late')); await soon();
  assert.equal(restingWhy('gemini', MODEL), null); // slow is not broken

  asked = []; reply = {}; await ask('chat'); t.mock.timers.tick(3000); await soon();
  assert.deepEqual(asked.map((a) => a.model), [MODEL]); // a quick answer costs one question, not two

  asked = []; reply[MODEL] = slow;
  const written = ask('smart'); await soon(); t.mock.timers.tick(3000); await soon();
  assert.deepEqual(asked.map((a) => a.model), [MODEL]); // writing takes its time
  late(say('done')); assert.equal((await written).text, 'done');
});
