// The models each connected AI account can really use, asked live from the provider so the list never goes stale.
import { env, has } from './env';
import { CC_MODELS, claudeCodeReady } from './claude-code';
import { claude, COMPAT_BASE, KEYS, PROVIDER_NAME, type Provider } from './llm';
import { jfetch } from './integrations/http';
import { errMsg } from './util';

export type ModelOption = { id: string; label: string };
export type ModelGroup = { provider: Provider; name: string; models: ModelOption[]; error?: string };

const NOT_CHAT = /embed|tts|audio|image|live|realtime|transcri|whisper|moderation|instruct|search|guard|aqa|imagen|veo|sora|dall|robotics|computer-use/i;

async function load(p: Provider): Promise<ModelOption[]> {
  if (p === 'anthropic') {
    const page = await claude().models.list({ limit: 100 });
    // The CRM always lets Claude decide how much to think, so older models without that are left out.
    return page.data.filter((m) => m.capabilities?.thinking?.types?.adaptive?.supported !== false && m.capabilities !== null || /-5-/.test(m.id)).map((m) => ({ id: m.id, label: m.display_name }));
  }
  const j = await jfetch<{ data: { id: string; name?: string; created?: number; supported_parameters?: string[] }[] }>(`${COMPAT_BASE[p]}/models`, { headers: { authorization: `Bearer ${env(KEYS[p])}` } });
  return j.data
    .map((m) => ({ ...m, id: m.id.replace(/^models\//, '') }))
    .filter((m) => !NOT_CHAT.test(m.id) && (p !== 'openai' || /^(gpt|o\d|chatgpt)/.test(m.id)) && (p !== 'gemini' || /^gemini/.test(m.id)) && (p !== 'openrouter' || m.supported_parameters?.includes('tools')))
    .sort((a, b) => (b.created ?? 0) - (a.created ?? 0) || b.id.localeCompare(a.id))
    .map((m) => ({ id: m.id, label: m.name ?? m.id }));
}

let cache: { at: number; sig: string; groups: ModelGroup[] } | undefined;
export async function listModels(): Promise<ModelGroup[]> {
  const mine: ModelGroup[] = claudeCodeReady() ? [{ provider: 'claude_code', name: 'Claude Code (this computer, no key)', models: CC_MODELS.map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1) })) }] : [];
  const ps = (['anthropic', 'gemini', 'openai', 'groq', 'openrouter'] as Provider[]).filter((p) => has(KEYS[p]));
  const sig = ps.map((p) => p + env(KEYS[p])).join('|');
  if (cache && cache.sig === sig && Date.now() - cache.at < 10 * 60_000) return [...cache.groups, ...mine];
  const groups = await Promise.all(ps.map(async (provider): Promise<ModelGroup> => {
    const name = PROVIDER_NAME[provider];
    try { return { provider, name, models: await load(provider) }; } catch (e) { return { provider, name, models: [], error: errMsg(e).slice(0, 160) }; }
  }));
  if (groups.every((g) => !g.error)) cache = { at: Date.now(), sig, groups };
  return [...groups, ...mine];
}
