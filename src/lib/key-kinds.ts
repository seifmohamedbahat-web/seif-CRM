// Which service a pasted key belongs to. Only starts that belong to one service are listed; for the rest the owner picks it.
import { isStorable } from './stored-keys';

const KINDS: [RegExp, string][] = [
  [/^sk-ant-/, 'ANTHROPIC_API_KEY'],
  [/^(AIza[\w-]{30,}|AQ\.[\w-]{20,})$/, 'GEMINI_API_KEY'],
  [/^sk-or-/, 'OPENROUTER_API_KEY'],
  [/^sk-[\w-]{20,}$/, 'OPENAI_API_KEY'],
  [/^gsk_/, 'GROQ_API_KEY'],
  [/^apify_api_/, 'APIFY_TOKEN'],
  [/^re_\w{12,}$/, 'RESEND_API_KEY'],
  [/^sk_[0-9a-f]{40,}$/, 'ELEVENLABS_API_KEY'],
  [/^(ghp_|github_pat_)/, 'GITHUB_TOKEN_HQ'],
  [/^vcp_/, 'VERCEL_TOKEN'],
  [/^sbp_/, 'SUPABASE_ACCESS_TOKEN'],
  [/^\d+-\w+\.apps\.googleusercontent\.com$/, 'GOOGLE_CLIENT_ID'],
  [/^GOCSPX-/, 'GOOGLE_CLIENT_SECRET'],
  [/^prtapi_/, 'SHOPIFY_PARTNER_TOKEN'],
];
/** Keys that look like any other random text. */
export const NO_SHAPE: Record<string, string> = { APOLLO_API_KEY: 'Apollo', ETHERSCAN_API_KEY: 'Etherscan', HUNTER_API_KEY: 'Hunter', WINDSOR_API_KEY: 'Windsor.ai', BLAND_API_KEY: 'Bland' };

/** One key or several, also as NAME=value. `service` is what the owner picked, for a key with no shape of its own. */
export function readKeys(text: string, service = ''): Record<string, string> {
  const out: Record<string, string> = {}, words = text.split(/[\s,;]+/).map((w) => w.replace(/^["']|["']$/g, '')).filter(Boolean);
  for (const w of words) {
    const [, name, value] = w.match(/^([A-Z][A-Z0-9_]+)=["']?(.+?)["']?$/) ?? [];
    if (name && isStorable(name)) { out[name] = value; continue; }
    const kind = KINDS.find(([re]) => re.test(w))?.[1] ?? (words.length === 1 && NO_SHAPE[service] ? service : '');
    if (!kind) throw new Error(words.length > 1 ? 'One of these is not a key I know. Paste them one at a time' : 'I cannot tell which service this key is from. Choose it in the list and press Connect again');
    out[kind] = w;
  }
  if (!words.length) throw new Error('Paste a key first');
  return out;
}
