// LLM layer. Claude is the brain of every agent whenever ANTHROPIC_API_KEY is set (official Anthropic SDK).
// Gemini/Groq/OpenRouter remain as optional fallbacks, and an offline "template" mode keeps the CRM usable with no key.
import Anthropic from '@anthropic-ai/sdk';
import { env, has } from './env';

export type Role = 'system' | 'user' | 'assistant' | 'tool';
export type ToolCall = { id: string; name: string; args: Record<string, unknown> };
export type Msg = { role: Role; content: string; toolCalls?: ToolCall[]; toolCallId?: string; toolName?: string; isError?: boolean;
  /** Claude's untouched content blocks. Thinking blocks must be replayed exactly, so tool turns send these back as is. */
  raw?: Anthropic.Beta.BetaContentBlock[] };
export type ToolDef = { name: string; description: string; parameters: Record<string, unknown> };
/** fast = classification · smart = writing and chat · code = the Builder agent */
export type Tier = 'fast' | 'smart' | 'code';
export type Provider = 'anthropic' | 'gemini' | 'groq' | 'openrouter' | 'custom' | 'template';

export function activeProvider(): Provider {
  const forced = env('LLM_PROVIDER') as Provider;
  if (forced) return forced;
  if (has('ANTHROPIC_API_KEY')) return 'anthropic';
  if (has('LLM_BASE_URL')) return 'custom'; // any OpenAI-compatible endpoint (Ollama, LM Studio, vLLM, a gateway…)
  if (has('GEMINI_API_KEY')) return 'gemini';
  if (has('GROQ_API_KEY')) return 'groq';
  if (has('OPENROUTER_API_KEY')) return 'openrouter';
  return 'template';
}

const MODELS: Record<Exclude<Provider, 'template'>, { fast: string; smart: string; code?: string }> = {
  custom: { fast: env('LLM_MODEL') || 'default', smart: env('LLM_MODEL') || 'default' },
  anthropic: { fast: 'claude-haiku-5-5', smart: 'claude-sonnet-5-6', code: 'claude-opus-5-6' },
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
  p === 'template' ? 'template' : env(`LLM_MODEL_${tier.toUpperCase()}`) || (MODELS[p][tier] ?? MODELS[p].smart);

export type ChatOpts = { messages: Msg[]; tools?: ToolDef[]; tier?: Tier; json?: boolean; maxTokens?: number; temperature?: number };
export type ChatResult = { text: string; toolCalls: ToolCall[]; provider: Provider; model: string; raw?: Anthropic.Beta.BetaContentBlock[] };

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
  return { text: msg.content ?? '', toolCalls, provider: p, model: model(p, tier) };
}

// ── Claude (Messages API through the official SDK) ──
let client: { key: string; sdk: Anthropic } | undefined;
export function claude(key = env('ANTHROPIC_API_KEY')): Anthropic {
  if (!key) throw new LlmUnavailable('No Claude API key. Add it in Settings → Connections.');
  if (client?.key !== key) client = { key, sdk: new Anthropic({ apiKey: key, authToken: null }) };
  return client.sdk;
}

/** Turns SDK errors into something the owner can act on. */
export function claudeError(e: unknown): Error {
  if (e instanceof Anthropic.AuthenticationError) return new Error('Claude rejected the API key. Check it in Settings → Connections.');
  if (e instanceof Anthropic.PermissionDeniedError) return new Error('This Claude key has no access to the requested model.');
  if (e instanceof Anthropic.RateLimitError) return new Error('Claude rate limit reached. Wait a minute and try again.');
  if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message)) return new Error('Your Claude account is out of credit. Top it up at platform.claude.com → Billing.');
  if (e instanceof Anthropic.APIConnectionError) return new Error('Could not reach the Claude API. Check the internet connection.');
  return e instanceof Error ? e : new Error(String(e));
}

const EFFORT: Record<Tier, 'low' | 'medium'> = { fast: 'low', smart: 'medium', code: 'medium' };

export function toClaudeMessages(msgs: Msg[]): Anthropic.Beta.BetaMessageParam[] {
  const out: Anthropic.Beta.BetaMessageParam[] = [];
  for (const m of msgs) {
    if (m.role === 'system') continue;
    if (m.role === 'tool') {
      // Every result of one turn goes in a single user message.
      const block: Anthropic.Beta.BetaToolResultBlockParam = { type: 'tool_result', tool_use_id: m.toolCallId!, content: m.content, ...(m.isError ? { is_error: true } : {}) };
      const last = out[out.length - 1];
      if (last?.role === 'user' && Array.isArray(last.content)) last.content.push(block);
      else out.push({ role: 'user', content: [block] });
    } else if (m.role === 'assistant' && m.raw) {
      out.push({ role: 'assistant', content: m.raw as Anthropic.Beta.BetaContentBlockParam[] });
    } else if (m.content) out.push({ role: m.role, content: m.content });
  }
  return out;
}

async function anthropic(o: ChatOpts, tier: Tier): Promise<ChatResult> {
  const id = model('anthropic', tier);
  let r: Anthropic.Beta.BetaMessage;
  try {
    r = await claude().beta.messages.create({
      model: id,
      // Thinking counts toward max_tokens, so length is steered by the prompt and effort, not by a tight cap.
      max_tokens: Math.max(o.maxTokens ?? 0, tier === 'fast' ? 4096 : 16000),
      system: o.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n') || undefined,
      messages: toClaudeMessages(o.messages),
      tools: o.tools?.length ? o.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters as Anthropic.Beta.BetaTool.InputSchema })) : undefined,
      thinking: { type: 'adaptive' },
      output_config: { effort: EFFORT[tier] },
      cache_control: { type: 'ephemeral' }, // tools + system + history are re-read cheaply on every step of the loop
      // If a safety classifier declines, the API retries on the model Anthropic recommends (not offered on Haiku).
      ...(id.includes('haiku') ? {} : { fallbacks: 'default' as const, betas: ['server-side-fallback-2026-07-01' as const] }),
    });
  } catch (e) { throw claudeError(e); }

  if (r.stop_reason === 'refusal') throw new Error('Claude declined this request. Try rephrasing it.');
  const text = r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  const toolCalls = r.content.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, args: (b.input ?? {}) as Record<string, unknown> }] : []));
  // A cut-off reply can hold half-written tool input: never run it.
  if (r.stop_reason !== 'tool_use' && toolCalls.length) throw new Error('Claude ran out of room mid-step. Ask for a smaller change.');
  return { text, toolCalls, provider: 'anthropic', model: r.model, raw: r.content };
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
