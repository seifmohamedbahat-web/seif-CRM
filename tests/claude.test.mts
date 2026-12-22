// Runs the real agent code against a fake Claude API that enforces the rules of the current models.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';

type Body = Record<string, any>;
const seen: { body: Body; headers: Record<string, unknown> }[] = [];
let replies: (Body | { status: number; error: Body })[] = [];
let server: Server;

before(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d)).on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      seen.push({ body, headers: req.headers });
      const bad = ['temperature', 'top_p', 'top_k'].find((k) => k in body) ?? (body.thinking?.type !== 'adaptive' ? 'thinking' : null) ?? (['any', 'tool'].includes(body.tool_choice?.type) ? 'tool_choice' : null) ?? (body.messages?.at(-1)?.role === 'assistant' ? 'prefill' : null) ?? (body.messages?.[0]?.role !== 'user' ? 'first role' : null);
      const r = bad ? { status: 400, error: { type: 'invalid_request_error', message: `rejected: ${bad}` } } : replies.shift()!;
      res.setHeader('content-type', 'application/json');
      if ('status' in r && r.error) { res.statusCode = r.status as number; res.end(JSON.stringify({ type: 'error', error: r.error })); return; }
      res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: body.model, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, ...r }));
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  process.env.ANTHROPIC_API_KEY = 'test-key';
});
after(() => server.close());

const say = (text: string) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn' });

test('Claude is the provider even when other keys exist, with the right model per job', async () => {
  const { activeProvider, chat } = await import('../src/lib/llm');
  process.env.GEMINI_API_KEY = 'x';
  assert.equal(activeProvider(), 'anthropic');
  for (const [tier, id] of [['fast', 'claude-haiku-5-5'], ['smart', 'claude-sonnet-5-6'], ['chat', 'claude-sonnet-5-6']] as const) {
    replies = [say('ok')];
    const r = await chat({ messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'hi' }], tier, temperature: 0.7, maxTokens: 10 });
    assert.equal(r.text, 'ok');
    const { body, headers } = seen.at(-1)!;
    assert.equal(body.model, id);
    assert.equal('fallbacks' in body, tier !== 'fast');
    assert.equal(headers.authorization, 'Bearer test-key');
    assert.ok(body.max_tokens >= 4096);
  }
});

test('thinking blocks go back untouched and parallel results share one user message', async () => {
  const { toClaudeMessages } = await import('../src/lib/llm');
  const raw = [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: 'a', name: 't', input: {} }, { type: 'tool_use', id: 'b', name: 't', input: {} }] as never;
  const out = toClaudeMessages([{ role: 'user', content: 'q' }, { role: 'assistant', content: '', raw }, { role: 'tool', content: '1', toolCallId: 'a' }, { role: 'tool', content: '2', toolCallId: 'b', isError: true }]);
  assert.equal(out.length, 3);
  assert.deepEqual(out[1].content, raw);
  assert.deepEqual((out[2].content as Body[]).map((b) => [b.tool_use_id, b.is_error]), [['a', undefined], ['b', true]]);
});

test('refusals, cut-off tool calls and bad keys become clear errors', async () => {
  const { chat } = await import('../src/lib/llm');
  const ask = () => chat({ messages: [{ role: 'user', content: 'x' }] });
  replies = [{ content: [], stop_reason: 'refusal' }];
  await assert.rejects(ask, /declined/);
  replies = [{ content: [{ type: 'tool_use', id: 'a', name: 't', input: {} }], stop_reason: 'max_tokens' }];
  await assert.rejects(ask, /ran out of room/);
  replies = [{ status: 401, error: { type: 'authentication_error', message: 'invalid x-api-key' } }];
  await assert.rejects(ask, /rejected the API key/);
});

test('sending and publishing wait for a person', async () => {
  const { runChat } = await import('../src/lib/agents/chat');
  const { confirmLabel, TOOLS } = await import('../src/lib/agents/tools');
  assert.equal(typeof runChat, 'function');
  for (const t of TOOLS) if ('user_confirmed' in (t.def.parameters as Body).properties) assert.ok(confirmLabel(t.def.name), t.def.name);
});

test('history always starts on a user message', async () => {
  const { recent } = await import('../src/lib/agents/chat');
  const h = Array.from({ length: 9 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: String(i) }) as const);
  assert.equal(recent([...h], 4)[0].role, 'user');
});
