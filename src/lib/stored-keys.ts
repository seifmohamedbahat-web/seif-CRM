// API keys pasted in Settings → Connections. Encrypted at rest (AES-256-GCM, key derived from AUTH_SECRET) in the
// `integrations` table as provider = 'key:<NAME>'. They are never sent back to the browser.
import { sql } from './db';
import { decrypt, encrypt } from './crypto';
import { signedIn, signins, storedKeys } from './env';
import { isLocal } from './local';
import { githubLogin } from './computer-login';
import { isService } from './integrations/services';

/** Only these may be stored from the UI. Core secrets (DATABASE_URL, AUTH_SECRET, CRON_SECRET, SETUP_TOKEN) stay env-only. */
export const STORABLE = [
  'ANTHROPIC_API_KEY', 'PUBLIC_URL',
  'APIFY_TOKEN', 'HUNTER_API_KEY', 'APOLLO_API_KEY', 'ETHERSCAN_API_KEY',
  'RESEND_API_KEY', 'OUTREACH_FROM', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'REPLY_WEBHOOK_SECRET',
  'CAL_WEBHOOK_SECRET', 'CAL_BOOKING_URL',
  'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET',
  'GITHUB_TOKEN_HQ', 'GITHUB_TOKEN_CLIENTS', 'VERCEL_TOKEN', 'VERCEL_TEAM_ID',
  'SUPABASE_ACCESS_TOKEN', 'NAMECHEAP_DOMAINS', 'NAMECHEAP_API_USER', 'NAMECHEAP_API_KEY', 'NAMECHEAP_CLIENT_IP',
  'GEMINI_API_KEY', 'OPENAI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'ELEVENLABS_API_KEY',
  'SHOPIFY_PARTNER_ID', 'SHOPIFY_PARTNER_TOKEN', 'IMPACT_ACCOUNT_SID', 'IMPACT_AUTH_TOKEN',
  'WINDSOR_API_KEY', 'POSTIZ_URL', 'POSTIZ_API_KEY', 'BLAND_API_KEY',
] as const;
export const isStorable = (k: string) => (STORABLE as readonly string[]).includes(k);

const TTL = 15_000; // other server instances pick up a change within this window
let loadedAt = 0;
let saved = new Set<string>();

export async function loadStoredKeys(force = false) {
  if (!force && Date.now() - loadedAt < TTL) return;
  const rows = await sql`select provider, secret, meta from integrations where secret is not null and (provider like 'key:%' or (provider like 'signin:%' and status = 'connected'))`;
  const next: Record<string, string> = {};
  const on = rows.filter((r) => String(r.provider).startsWith('signin:') && isService(String(r.provider).slice(7))).map((r) => String((r.meta as { key?: string }).key));
  for (const r of rows.filter((x) => String(x.provider).startsWith('key:'))) {
    const name = String(r.provider).slice(4);
    if (!isStorable(name)) continue;
    try { next[name] = decrypt(r.secret); } catch { console.warn(`Stored key ${name} cannot be decrypted (AUTH_SECRET changed?). Paste it again.`); }
  }
  saved = new Set(Object.keys(next));
  const set = Object.fromEntries((await sql`select key, value from settings where key in ('ai', 'signins')`).map((r) => [r.key, r.value]));
  const allowed = isLocal() ? set.signins : null; // the sign-ins belong to this computer, never to the online copy
  Object.assign(signins(), { github: !!allowed?.github, vercel: !!allowed?.vercel });
  if (allowed?.github && !next.GITHUB_TOKEN_HQ) { const t = await githubLogin(); if (t) next.GITHUB_TOKEN_HQ = t; }
  signedIn().clear();
  for (const k of on) signedIn().add(k);
  globalThis.__storedKeys = next;
  globalThis.__aiChoices = set.ai ?? {};
  loadedAt = Date.now();
}

export async function storeKeys(values: Record<string, string>) {
  for (const [name, value] of Object.entries(values)) {
    if (!isStorable(name)) throw new Error(`${name} cannot be stored here`);
    await sql`insert into integrations (provider, secret, status) values (${'key:' + name}, ${encrypt(value)}, 'connected')
      on conflict (provider) do update set secret = excluded.secret, status = 'connected', last_error = null, updated_at = now()`;
  }
  await loadStoredKeys(true);
}

export async function forgetKeys(names: string[]) {
  await sql`update integrations set secret = null, status = 'disconnected', updated_at = now() where provider in ${sql(names.filter(isStorable).map((n) => 'key:' + n))}`;
  await loadStoredKeys(true);
}

export const isStored = (k: string) => saved.has(k) && !!storedKeys()[k];
