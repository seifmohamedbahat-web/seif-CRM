// Provider-agnostic LLM layer. $0 by default: Gemini/Groq/OpenRouter free tiers via the OpenAI-compatible API,
// Anthropic when a key is present, and an offline "template" mode so every agent still works with no key at all.
import { env, has } from './env';

export type Role = 'system' | 'user' | 'assistant' | 'tool';
export type ToolCall = { id: string; name: string; args: Record<string, unknown> };
export type Msg = { role: Role; content: string; toolCalls?: ToolCall[]; toolCallId?: string; toolName?: string };
export type ToolDef = { name: string; description: string; parameters: Record<string, unknown> };
export type Tier = 'fast' | 'smart';
export type Provider = 'anthropic' | 'gemini' | 'groq' | 'openrouter' | 'custom' | 'template';

export function activeProvider(): Provider {
  const forced = env('LLM_PROVIDER') as Provider;
  if (forced) return forced;
  if (has('LLM_BASE_URL')) return 'custom'; // any OpenAI-compatible endpoint (Ollama, LM Studio, vLLM, a gateway…)
  if (has('GEMINI_API_KEY')) return 'gemini';
  if (has('GROQ_API_KEY')) return 'groq';
  if (has('OPENROUTER_API_KEY')) return 'openrouter';
  if (has('ANTHROPIC_API_KEY')) return 'anthropic';
  return 'template';
}

const MODELS: Record<Exclude<Provider, 'template'>, Record<Tier, string>> = {
  custom: { fast: env('LLM_MODEL') || 'default', smart: env('LLM_MODEL') || 'default' },
  anthropic: { fast: 'claude-haiku-5-5', smart: 'claude-sonnet-5-5' },
  gemini: { fast: 'gemini-2.5-flash', smart: 'gemini-2.5-flash' },
  groq: { fast: 'llama-3.3-70b-versatile', smart: 'llama-3.3-70b-versatile' },
  openrouter: { fast: 'meta-llama/llama-3.3-70b-instruct:free', smart: 'meta-llama/llama-3.3-70b-instruct:free' },
};
const COMPAT_BASE: Record<string, string> = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
};
const KEYS: Record<string, string> = { custom: 'LLM_API_KEY', gemini: 'GEMINI_API_KEY', groq: 'GROQ_API_KEY', openrouter: 'OPENROUTER_API_KEY', anthropic: 'ANTHROPIC_API_KEY' };

export const model = (p: Provider, tier: Tier) =>
  p === 'template' ? 'template' : env(tier === 'fast' ? 'LLM_MODEL_FAST' : 'LLM_MODEL_SMART') || MODELS[p][tier];

export type ChatOpts = { messages: Msg[]; tools?: ToolDef[]; tier?: Tier; json?: boolean; maxTokens?: number; temperature?: number };
export type ChatResult = { text: string; toolCalls: ToolCall[]; provider: Provider };

export class LlmUnavailable extends Error {}

export async function chat(opts: ChatOpts): Promise<ChatResult> {
  const p = activeProvider();
  if (p === 'template') throw new LlmUnavailable('No LLM key configured (template mode).');
  const tier = opts.tier ?? 'smart';
  return p === 'anthropic' ? anthropic(opts, tier) : compat(p, opts, tier);
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, retries = 2) {
  let last = '';
  for (let i = 0; i <= retries; i++) {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    if (r.ok) return r.json();
    last = `${r.status} ${(await r.text()).slice(0, 400)}`;
    if (![429, 500, 502, 503, 529].includes(r.status)) break;
    await new Promise((res) => setTimeout(res, 1200 * (i + 1)));
  }
  throw new Error(`LLM request failed: ${last}`);
}

// ── OpenAI-compatible (Gemini / Groq / OpenRouter) ──
async function compat(p: Provider, o: ChatOpts, tier: Tier): Promise<ChatResult> {
  const messages = o.messages.map((m) => {
    if (m.role === 'tool') return { role: 'tool', tool_call_id: m.toolCallId, content: m.content };
    if (m.role === 'assistant' && m.toolCalls?.length)
      return { role: 'assistant', content: m.content || null, tool_calls: m.toolCalls.map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: JSON.stringify(t.args) } })) };
    return { role: m.role, content: m.content };
  });
  const body: Record<string, unknown> = { model: model(p, tier), messages, max_tokens: o.maxTokens ?? 2048, temperature: o.temperature ?? 0.7 };
  if (o.tools?.length) body.tools = o.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
  if (o.json && !o.tools?.length) body.response_format = { type: 'json_object' };
  const baseUrl = p === 'custom' ? env('LLM_BASE_URL').replace(/\/$/, '') : COMPAT_BASE[p];
  const j = await postJson(`${baseUrl}/chat/completions`, { authorization: `Bearer ${env(KEYS[p]) || 'none'}` }, body);
  const msg = j.choices?.[0]?.message ?? {};
  const toolCalls: ToolCall[] = (msg.tool_calls ?? []).map((t: { id?: string; function: { name: string; arguments: string } }, i: number) => ({
    id: t.id || `call_${i}`, name: t.function.name, args: safeJson(t.function.arguments) ?? {},
  }));
  return { text: msg.content ?? '', toolCalls, provider: p };
}

// ── Anthropic Messages API ──
async function anthropic(o: ChatOpts, tier: Tier): Promise<ChatResult> {
  const system = o.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const messages: { role: string; content: unknown }[] = [];
  for (const m of o.messages) {
    if (m.role === 'system') continue;
    if (m.role === 'tool') {
      const block = { type: 'tool_result', tool_use_id: m.toolCallId, content: m.content };
      const last = messages[messages.length - 1];
      if (last?.role === 'user' && Array.isArray(last.content)) (last.content as unknown[]).push(block);
      else messages.push({ role: 'user', content: [block] });
    } else if (m.role === 'assistant' && m.toolCalls?.length) {
      messages.push({ role: 'assistant', content: [...(m.content ? [{ type: 'text', text: m.content }] : []), ...m.toolCalls.map((t) => ({ type: 'tool_use', id: t.id, name: t.name, input: t.args }))] });
    } else messages.push({ role: m.role, content: m.content });
  }
  const body: Record<string, unknown> = { model: model('anthropic', tier), max_tokens: o.maxTokens ?? 2048, system, messages, temperature: o.temperature ?? 0.7 };
  if (o.tools?.length) body.tools = o.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  const j = await postJson('https://api.anthropic.com/v1/messages', { 'x-api-key': env('ANTHROPIC_API_KEY'), 'anthropic-version': '2023-06-01' }, body);
  let text = '';
  const toolCalls: ToolCall[] = [];
  for (const b of j.content ?? []) {
    if (b.type === 'text') text += b.text;
    if (b.type === 'tool_use') toolCalls.push({ id: b.id, name: b.name, args: b.input ?? {} });
  }
  return { text, toolCalls, provider: 'anthropic' };
}

export function safeJson<T = Record<string, unknown>>(s: string | undefined | null): T | null {
  if (!s) return null;
  const t = s.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(t) as T; } catch { /* fall through */ }
  const m = t.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]) as T; } catch { /* ignore */ } }
  return null;
}

/** Ask for JSON; returns null (so callers fall back to templates) when no LLM is configured or output is unusable. */
export async function askJson<T = Record<string, unknown>>(system: string, user: string, tier: Tier = 'fast'): Promise<T | null> {
  if (activeProvider() === 'template') return null;
  try {
    const r = await chat({ messages: [{ role: 'system', content: system + '\nReply with a single valid JSON object only. No prose, no markdown fences.' }, { role: 'user', content: user }], tier, json: true, temperature: 0.6 });
    return safeJson<T>(r.text);
  } catch (e) {
    console.error('askJson failed:', e);
    return null;
  }
}
