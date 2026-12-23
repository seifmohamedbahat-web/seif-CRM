// The one AI of this CRM: Gemini, on the owner's free key. The chat, the voice and every agent use the same model.
// Google gives 500 free answers a day for it. When it is busy or the day is used up, the spare model of the same key answers (500 more),
// and after that the free models of OpenRouter. Nothing here costs money.
import { env, has } from './env';
import { packed } from './pack';
import { firstAnswer } from './race';
import { plainError } from './util';

export type Role = 'system' | 'user' | 'assistant' | 'tool';
export type ToolCall = { id: string; name: string; args: Record<string, unknown> };
export type Msg = { role: Role; content: string; toolCalls?: ToolCall[]; toolCallId?: string; toolName?: string;
  /** The model's own tool calls, untouched. Gemini keeps its thinking in them and may refuse them without it. */
  raw?: unknown };
export type ToolDef = { name: string; description: string; parameters: Record<string, unknown> };
/** How long it thinks: fast = sorting replies · chat = the assistant and the voice · smart = writing. The model is the same. */
export type Tier = 'fast' | 'smart' | 'chat';
export type Provider = 'gemini' | 'openrouter';

export const MODEL = 'gemini-3.5-flash-lite';
export const SPARE = 'gemini-3.1-flash-lite';
/** Writes speech down in about a second, in whatever language it is spoken. */
const EAR = 'gemini-transcribe-1';
/** Speaks Egyptian Arabic and English. Used when ElevenLabs is not connected or has no free credits left. */
const MOUTH = ['gemini-3.8-flash-lite-tts', 'gemini-3.1-flash-tts-preview'];
const EFFORT: Record<Tier, 'low' | 'high'> = { fast: 'low', chat: 'low', smart: 'high' };

type Use = { provider: Provider; model: string };
const G = (model: string): Use => ({ provider: 'gemini', model });
/** Who is asked, in this order. The third is Google's name for "the newest of this kind", for the day the first two are retired. */
// When one cannot answer, the next one is asked at once. All of them are free: Google's three, then the free DeepSeek, OpenAI (its open model) and Llama of OpenRouter, and last OpenRouter's own pick.
const R = (model: string): Use => ({ provider: 'openrouter', model });
const LINE: Use[] = [G(MODEL), G(SPARE), G('gemini-flash-lite-latest'), R('deepseek/deepseek-chat-v3.1:free'), R('openai/gpt-oss-120b:free'), R('meta-llama/llama-3.3-70b-instruct:free'), R('openrouter/free')];
const KEY: Record<Provider, string> = { gemini: 'GEMINI_API_KEY', openrouter: 'OPENROUTER_API_KEY' };
const CHAT_URL: Record<Provider, string> = { gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', openrouter: 'https://openrouter.ai/api/v1/chat/completions' };

export class LlmUnavailable extends Error {}
export const aiReady = () => LINE.some((u) => has(KEY[u.provider]));

/** Models that could not answer rest for a while, which means they are asked last. A refused key rests all models of that key. */
const resting = (): Map<string, { until: number; why: string }> => ((globalThis as { __aiResting?: Map<string, { until: number; why: string }> }).__aiResting ??= new Map());
const whyResting = (k: string) => { const r = resting().get(k); return r && r.until > Date.now() ? r.why : null; };
export const restingWhy = (p: Provider, id?: string): string | null => whyResting(p) ?? (id ? whyResting(`${p}:${id}`) : null);
export const wakeAll = () => resting().clear();
/** A model that is asked outside of this file, such as the live voice, did not answer. */
export const tired = (model: string, e: unknown) => rest({ provider: 'gemini', model }, e);

function rest({ provider, model }: Use, e: unknown) {
  const { status = 0, detail = '' } = e as { status?: number; detail?: string };
  const account = [401, 402, 403].includes(status) || /API key/i.test(detail);
  const [minutes, why] = account ? [30, plainError(e)]
    : status === 429 && /PerDay/i.test(detail) ? [60, `The free answers of today are used up for ${model}. They come back at 10:00 in the morning.`]
    : status === 429 ? [1, `${model} was asked too often in one minute.`]
    : status === 404 ? [24 * 60, `Google no longer offers ${model}.`]
    : status >= 500 ? [2, `${model} is too busy at the moment.`]
    : [400, 413, 422].includes(status) ? [0, ''] // the request was odd, the AI is fine
    : [/did not answer/.test(plainError(e)) ? 5 : 1, plainError(e)];
  if (minutes) resting().set(account ? provider : `${provider}:${model}`, { why: String(why), until: Date.now() + Number(minutes) * 60_000 });
}

/** The ones that rest go to the back of the line. They are still asked when nobody else is left. */
function line(all: Use[] = LINE): Use[] {
  const on = all.filter((u) => has(KEY[u.provider]));
  return [...on.filter((u) => !restingWhy(u.provider, u.model)), ...on.filter((u) => restingWhy(u.provider, u.model))];
}
/** Who does the work right now. Null without a key. */
export const aiNow = (): Use | null => line()[0] ?? null;
/** Said on the pages while the one model cannot answer. */
export function aiNote(): string | null {
  const why = has(KEY.gemini) && restingWhy('gemini', MODEL), now = aiNow();
  return why ? `${why}${now && now.model !== MODEL ? ` Until then the agents work on ${now.model}.` : ''}` : null;
}

/** After this long without an answer the next in line is asked as well, and the first answer counts. Google's free line answers in one second or in ten. */
const HURRY: Record<Tier, number> = { chat: 2500, fast: 6000, smart: 15_000 }, NEVER = 2 ** 31 - 1;
/** Google's free models are busy for some seconds at a time. So they are asked again after these pauses before anybody gives up. */
const PAUSES: Record<Tier, number[]> = { chat: [1000], fast: [1500], smart: [1500] };
const comesBack = (e: unknown) => { const { status = 0, detail = '' } = (e ?? {}) as { status?: number; detail?: string }; return status >= 500 || (status === 429 && !/PerDay/i.test(detail)); };

/** Asks down the line until somebody answers. `patient`: the free models of OpenRouter write worse Arabic, so they come only after the last pause. */
async function askInLine<T>(all: Use[], fn: (u: Use) => Promise<T>, o: { hurry: number; pauses: number[]; patient?: boolean }): Promise<T> {
  const who = line(all), failed = new Map<Use, unknown>();
  if (!who.length) throw new LlmUnavailable('Connect Gemini in Settings → Connectors. Its key is free.');
  const ask = (u: Use) => async () => {
    const same = restingWhy(u.provider) && [...failed].find(([x]) => x !== u && x.provider === u.provider);
    if (same) throw same[1]; // the key was refused, so its other models would be too
    try { const r = await fn(u); resting().delete(`${u.provider}:${u.model}`); return r; } catch (e) { failed.set(u, e); rest(u, e); console.error(`${u.model} could not answer: ${plainError(e)}`); throw e; }
  };
  const own = who.filter((u) => u.provider === 'gemini'), turns = o.patient && own.length ? own : who;
  let first: unknown;
  for (const pause of [0, ...o.pauses]) {
    const now = pause ? turns.filter((u) => comesBack(failed.get(u))) : turns;
    if (!now.length) break;
    if (pause) await new Promise((ok) => setTimeout(ok, pause));
    try { return await firstAnswer(now.map(ask), o.hurry); } catch (e) { first ??= e; }
  }
  const others = who.filter((u) => !turns.includes(u));
  return others.length ? firstAnswer(others.map(ask), o.hurry).catch(() => { throw first; }) : Promise.reject(first);
}

async function post(u: Use, url: string, o: unknown, limitMs: number) {
  const { body, headers } = u.provider === 'gemini' ? packed(o) : { body: JSON.stringify(o), headers: { 'content-type': 'application/json' } };
  const r = await fetch(url, { method: 'POST', headers: { ...headers, ...(/openai|openrouter/.test(url) ? { authorization: `Bearer ${env(KEY[u.provider])}` } : { 'x-goog-api-key': env(KEY.gemini) }) }, body, signal: AbortSignal.timeout(limitMs) })
    .then(async (x) => ({ ok: x.ok, status: x.status, text: await x.text() }))
    .catch((e) => { throw (e as Error)?.name === 'TimeoutError' ? new Error(`${u.model} did not answer within ${limitMs / 1000} seconds`) : e; });
  if (r.ok) return JSON.parse(r.text);
  throw Object.assign(new Error(`${u.model}: ${r.status} ${r.text.slice(0, 400)}`), { status: r.status, detail: r.text });
}

/** Gemini refuses a step without its own mark, which a step that OpenRouter took does not have. This stand-in is the one Google's documents give for that. It wants it on the first call only. */
type RawCall = { extra_content?: { google?: { thought_signature?: string } } };
const marked = (calls: RawCall[]) => (calls[0]?.extra_content?.google?.thought_signature ? calls : calls.map((c, i) => (i ? c : { ...c, extra_content: { google: { thought_signature: 'skip_thought_signature_validator' } } })));

export type ChatOpts = { messages: Msg[]; tools?: ToolDef[]; tier?: Tier; json?: boolean; maxTokens?: number; temperature?: number };
export type ChatResult = { text: string; toolCalls: ToolCall[]; provider: Provider; model: string; raw?: unknown };

export async function chat(o: ChatOpts): Promise<ChatResult> {
  const tier = o.tier ?? 'smart';
  const messages = o.messages.map((m) =>
    m.role === 'tool' ? { role: 'tool', tool_call_id: m.toolCallId, content: m.content }
    : m.role === 'assistant' && m.toolCalls?.length ? { role: 'assistant', content: m.content || null, tool_calls: m.raw ?? m.toolCalls.map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: JSON.stringify(t.args) } })) }
    : { role: m.role, content: m.content });
  return askInLine(LINE, async (u) => {
    const body: Record<string, unknown> = { model: u.model, messages: u.provider === 'gemini' ? messages.map((m) => ('tool_calls' in m ? { ...m, tool_calls: marked(m.tool_calls as RawCall[]) } : m)) : messages, max_tokens: Math.max(o.maxTokens ?? 0, 8192), temperature: o.temperature ?? 0.7, ...(u.provider === 'gemini' ? { reasoning_effort: EFFORT[tier] } : {}) };
    if (o.tools?.length) body.tools = o.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
    if (o.json && !o.tools?.length) body.response_format = { type: 'json_object' };
    const j = await post(u, CHAT_URL[u.provider], body, u.provider === 'openrouter' ? 90_000 : tier === 'smart' ? 60_000 : 25_000);
    const msg = j.choices?.[0]?.message ?? {};
    type Call = { id?: string; function: { name: string; arguments: string } };
    const raw = ((msg.tool_calls ?? []) as Call[]).map((t, i) => ({ ...t, id: t.id || `call_${i}` }));
    return { text: msg.content ?? '', toolCalls: raw.map((t) => ({ id: t.id, name: t.function.name, args: safeJson(t.function.arguments) ?? {} })), provider: u.provider, model: u.model, raw: raw.length ? raw : undefined };
  }, { hurry: HURRY[tier], pauses: PAUSES[tier], patient: tier === 'smart' });
}

export type Part = { text?: string; inlineData?: { mimeType: string; data: string }; fileData?: { fileUri: string; mimeType: string } };
/** Gemini's own address, for what the chat above cannot carry: sound, pictures and video. */
export function gemini(parts: Part[], o: { models?: string[]; config?: object; /** Tools of Gemini itself, like Google Search. */ tools?: object[]; limitMs?: number; /** Somebody waits: after this many milliseconds the spare is asked too. */ hurryMs?: number } = {}): Promise<{ parts: Part[]; text: string; model: string; sources: { title: string; url: string }[] }> {
  return askInLine((o.models ?? [MODEL, SPARE]).map(G), async (u) => {
    const j = await post(u, `https://generativelanguage.googleapis.com/v1beta/models/${u.model}:generateContent`, { contents: [{ role: 'user', parts }], ...(o.tools ? { tools: o.tools } : {}), ...(o.config ? { generationConfig: o.config } : {}) }, o.limitMs ?? 60_000);
    const out = (j.candidates?.[0]?.content?.parts ?? []) as Part[];
    const chunks = (j.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) as { web?: { uri?: string; title?: string } }[];
    return { parts: out, text: out.map((p) => p.text ?? '').join('').trim(), model: u.model, sources: chunks.filter((c) => c.web?.uri).map((c) => ({ title: String(c.web!.title ?? ''), url: String(c.web!.uri) })) };
  }, { hurry: o.hurryMs ?? NEVER, pauses: [1500, 4000] });
}

/** What was said, in the language it was said in. */
export const hear = async (sound: Buffer, mimeType: string) => (await gemini([
  { inlineData: { mimeType, data: sound.toString('base64') } },
  { text: 'Write down exactly what is said, in the language it is spoken in. Egyptian Arabic stays Egyptian Arabic in Arabic letters, English words stay English. The assistant is called Seifo and the owner Seif. Only the words, nothing else.' },
], { models: [EAR, MODEL, SPARE], limitMs: 15_000 })).text;

/** The text as sound (WAV). */
export async function say(text: string): Promise<Buffer> {
  const { parts } = await gemini([{ text: text.slice(0, 1500) }], { models: MOUTH, limitMs: 25_000, config: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Charon' } } } } });
  const sound = parts.find((p) => p.inlineData)?.inlineData;
  if (!sound) throw new Error('Gemini sent no sound');
  const data = Buffer.from(sound.data, 'base64');
  if (data.subarray(0, 4).toString() === 'RIFF') return data;
  const rate = Number(/rate=(\d+)/.exec(sound.mimeType)?.[1] ?? 24000), h = Buffer.alloc(44); // bare samples: a browser needs the header in front
  h.write('RIFF'); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

export function safeJson<T = Record<string, unknown>>(s: string | undefined | null): T | null {
  if (!s) return null;
  const t = s.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(t) as T; } catch { /* fall through */ }
  const m = t.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]) as T; } catch { /* ignore */ } }
  return null;
}

/** Ask for JSON. Null (so callers fall back to their templates) without a key or when the answer is unusable. */
export async function askJson<T = Record<string, unknown>>(system: string, user: string, tier: Tier = 'fast'): Promise<T | null> {
  if (!aiReady()) return null;
  try {
    const r = await chat({ messages: [{ role: 'system', content: system + '\nReply with a single valid JSON object only. No prose, no markdown fences.' }, { role: 'user', content: user }], tier, json: true, temperature: 0.6 });
    return safeJson<T>(r.text);
  } catch (e) {
    console.error('askJson failed:', plainError(e));
    return null;
  }
}
