// Which service a pasted key belongs to. Only starts that belong to one service are listed; for the rest the owner picks it.
import { isStorable } from './stored-keys';

const KINDS: [RegExp, string][] = [
  [/^(AIza[\w-]{30,}|AQ\.[\w-]{20,})$/, 'GEMINI_API_KEY'],
  [/^sk-or-/, 'OPENROUTER_API_KEY'],
  [/^apify_api_/, 'APIFY_TOKEN'],
  [/^re_\w{12,}$/, 'RESEND_API_KEY'],
  [/^sk_[0-9a-f]{40,}$/, 'ELEVENLABS_API_KEY'],
  [/^(ghp_|github_pat_)/, 'GITHUB_TOKEN_HQ'],
  [/^vcp_/, 'VERCEL_TOKEN'],
  [/^sbp_/, 'SUPABASE_ACCESS_TOKEN'],
  [/^org_[0-9a-f]{40,}$/, 'BLAND_API_KEY'],
  [/^\d+-\w+\.apps\.googleusercontent\.com$/, 'GOOGLE_CLIENT_ID'],
  [/^GOCSPX-/, 'GOOGLE_CLIENT_SECRET'],
  [/^prtapi_/, 'SHOPIFY_PARTNER_TOKEN'],
  [/^cal_(live_)?\w{16,}$/, 'CAL_API_KEY'],
  [/^IR\w{18,}$/, 'IMPACT_ACCOUNT_SID'],
];
/** Keys that look like any other random text. */
export const NO_SHAPE: Record<string, string> = { APOLLO_API_KEY: 'Apollo', FATHOM_API_KEY: 'Fathom', IMPACT_AUTH_TOKEN: 'impact.com' };
/** Services this CRM does not use any more, because they cost money or were only a trial. */
const GONE: [RegExp, string][] = [[/^sk-ant-/, 'Claude'], [/^sk-(proj-|svcacct-)?[\w-]{20,}$/, 'ChatGPT'], [/^gsk_/, 'Groq']];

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
  // impact.com gives two values. The second has no shape, so it is known by standing next to the first.
  const random = words.filter((w, i) => words.indexOf(w) === i && /^(?=.*\d)(?=.*[A-Za-z])[\w.~-]{20,}$/.test(w) && ![...KINDS, ...GONE].some(([re]) => re.test(w)));
  if (out.IMPACT_ACCOUNT_SID && !out.IMPACT_AUTH_TOKEN && random.length === 1) out.IMPACT_AUTH_TOKEN = random[0];
  if (!Object.keys(out).length && words.length === 1 && NO_SHAPE[service]) out[service] = words[0];
  const gone = GONE.find(([re]) => words.some((w) => re.test(w)))?.[1];
  if (!Object.keys(out).length && gone) throw new Error(`${gone} is not used in this CRM any more. One free AI, Gemini, does everything, so there is nothing to connect here`);
  if (!Object.keys(out).length) throw new Error(words.length > 1 ? `There is no key in this text that I know. For ${Object.values(NO_SHAPE).join(', ')}: choose it in the list and paste only the key` : 'I cannot tell which service this key is from. Choose it in the list and press Connect again');
  return out;
}
