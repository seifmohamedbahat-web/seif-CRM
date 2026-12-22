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
  [/^org_[0-9a-f]{40,}$/, 'BLAND_API_KEY'],
];
/** Keys that look like any other random text. */
export const NO_SHAPE: Record<string, string> = { APOLLO_API_KEY: 'Apollo', ETHERSCAN_API_KEY: 'Etherscan', HUNTER_API_KEY: 'Hunter', WINDSOR_API_KEY: 'Windsor.ai', BLAND_API_KEY: 'Bland' };

/** What people and files write around a value. Never - or _, because keys can end with those. */
const bare = (w: string) => w.replace(/^["'`([{<*]+|["'`)\]}>*.!?:]+$/g, '');
/** Every key in a text: a whole message, a list, NAME=value or the file from Google. The words around them are ignored.
 *  `service` is what the owner picked, for a key with no shape of its own. */
export function readKeys(text: string, service = ''): Record<string, string> {
  const out: Record<string, string> = {}, words = text.split(/[\s,;]+/).map(bare).filter(Boolean);
  if (!words.length) throw new Error('Paste a key first');
  for (const w of words) {
    const [, name, value] = w.match(/^([A-Z][A-Z0-9_]+)=["']?(.+?)["']?$/) ?? [];
    if (name && isStorable(name)) { out[name] = value; continue; }
    for (const part of [w, ...w.split(/[:=]/).map(bare)]) {
      const kind = KINDS.find(([re]) => re.test(part))?.[1];
      if (kind) { out[kind] = part; break; }
    }
  }
  if (!Object.keys(out).length && words.length === 1 && NO_SHAPE[service]) out[service] = words[0];
  if (!Object.keys(out).length) throw new Error(words.length > 1 ? `There is no key in this text that I know. For ${Object.values(NO_SHAPE).join(', ')}: choose it in the list and paste only the key` : 'I cannot tell which service this key is from. Choose it in the list and press Connect again');
  return out;
}
