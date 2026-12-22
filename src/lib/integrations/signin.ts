// Connects a service through its own sign-in page, so there is no key to create, copy or paste (OAuth 2.1 with PKCE).
// The CRM introduces itself to the service, the owner presses Allow there, and the tokens stay encrypted in `integrations`.
import { createHash } from 'node:crypto';
import { sql } from '../db';
import { decrypt, encrypt, randomToken } from '../crypto';
import { appUrl, env } from '../env';
import { linksArePublic, publicUrl } from '../local';
import { loadStoredKeys, storeKeys } from '../stored-keys';
import { errMsg } from '../util';
import { jfetch } from './http';

type Service = {
  name: string;
  /** The key this sign-in stands in for. */
  key: string;
  /** Where the service describes its sign-in. OpenRouter has its own simpler one. */
  about?: string;
  /** Only what the CRM uses. */
  scope?: string;
  /** Its MCP server, when the sign-in is accepted only there. */
  mcp?: string;
  /** What the token is for, when that is not the MCP address itself. */
  resource?: string;
  /** Reads the CRM's card (/oauth-client.json) instead of registering the CRM. */
  card?: true;
};
const about = (host: string) => `https://${host}/.well-known/oauth-authorization-server`;
export const SERVICES = {
  elevenlabs: { name: 'ElevenLabs', key: 'ELEVENLABS_API_KEY', about: about('api.us.elevenlabs.io'), scope: 'text_to_speech user_read', card: true },
  apify: { name: 'Apify', key: 'APIFY_TOKEN', about: about('mcp.apify.com'), scope: 'full_api_access' },
  apollo: { name: 'Apollo', key: 'APOLLO_API_KEY', about: about('mcp.apollo.io'), scope: 'read_user_profile app_scopes mcp_scope people_match mixed_people_api_search', mcp: 'https://mcp.apollo.io/mcp' },
  resend: { name: 'Resend', key: 'RESEND_API_KEY', about: about('api.resend.com'), scope: 'emails:send' },
  windsor: { name: 'Windsor.ai', key: 'WINDSOR_API_KEY', about: about('mcp.windsor.ai'), scope: 'create offline_access', mcp: 'https://mcp.windsor.ai/' },
  metricool: { name: 'Metricool', key: 'METRICOOL', about: about('ai.metricool.com'), scope: 'mcp:read mcp:write', mcp: 'https://ai.metricool.com/mcp' },
  supabase: { name: 'Supabase', key: 'SUPABASE_ACCESS_TOKEN', about: about('api.supabase.com'), scope: 'organizations:read projects:read' },
  openrouter: { name: 'OpenRouter', key: 'OPENROUTER_API_KEY' },
  hunter: { name: 'Hunter', key: 'HUNTER_API_KEY', about: about('hunter.io'), scope: 'read', mcp: 'https://mcp.hunter.io/mcp', resource: 'https://mcp.hunter.io' },
} satisfies Record<string, Service>;
export type ServiceId = keyof typeof SERVICES;
export const isService = (id: string): id is ServiceId => Object.hasOwn(SERVICES, id);
const service = (id: ServiceId): Service => SERVICES[id];

const row = (id: ServiceId) => `signin:${id}`;
const back = () => `${appUrl()}/api/signin/callback`;
/** The CRM's card is read over the internet, so the laptop points at the copy on Vercel. */
const cardUrl = () => `${linksArePublic() ? publicUrl() : 'https://seif-crm.vercel.app'}/oauth-client.json`;

type Client = { id: string; secret?: string };
type Grant = { access_token: string; refresh_token?: string; expires_in?: number };
type Meta = { authorization_endpoint: string; token_endpoint: string; registration_endpoint?: string; revocation_endpoint?: string; token_endpoint_auth_methods_supported?: string[] };
/** What has to be remembered until the service sends the owner back. Kept encrypted in a cookie of that browser. */
export type Memo = { id: ServiceId; user: string; state: string; verifier: string; client: Client; token: string; then: ServiceId[]; bad: ServiceId[] };

const ask = (url: string, client: Client, body: Record<string, string>) => jfetch<Grant>(url, {
  method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
  body: new URLSearchParams({ ...body, client_id: client.id, ...(client.secret ? { client_secret: client.secret } : {}) }),
});
const resource = (s: Service): Record<string, string> => (s.mcp ? { resource: s.resource ?? s.mcp } : {});

/** The address of the service's sign-in page, and what to remember meanwhile. */
export async function begin(id: ServiceId, user: string, then: ServiceId[] = [], bad: ServiceId[] = []): Promise<{ url: string; memo: Memo }> {
  const s = service(id), verifier = randomToken(48), state = randomToken(24);
  const proof = { code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' };
  const memo: Memo = { id, user, state, verifier, client: { id: '' }, token: '', then, bad };
  if (!s.about) return { memo, url: `https://openrouter.ai/auth?${new URLSearchParams({ callback_url: `${back()}?state=${state}`, ...proof })}` };
  const m = await jfetch<Meta>(s.about);
  if (s.card) memo.client = { id: cardUrl() };
  else {
    const open = m.token_endpoint_auth_methods_supported?.includes('none');
    const r = await jfetch<{ client_id: string; client_secret?: string }>(m.registration_endpoint!, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Seifo CRM', redirect_uris: [back()], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: open ? 'none' : 'client_secret_post', scope: s.scope }),
    });
    memo.client = { id: r.client_id, secret: open ? undefined : r.client_secret };
  }
  memo.token = m.token_endpoint;
  return { memo, url: `${m.authorization_endpoint}?${new URLSearchParams({ response_type: 'code', client_id: memo.client.id, redirect_uri: back(), scope: s.scope!, state, ...proof, ...resource(s) })}` };
}

type Kept = { access: string; refresh?: string; client: Client };
const until = (g: Grant) => (g.expires_in ? Date.now() + g.expires_in * 1000 : null);

/** The owner pressed Allow: trades the one-time code for tokens and keeps them. */
export async function finish(memo: Memo, code: string) {
  const s = service(memo.id);
  if (!s.about) {
    const { key } = await jfetch<{ key: string }>('https://openrouter.ai/api/v1/auth/keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, code_verifier: memo.verifier, code_challenge_method: 'S256' }) });
    return storeKeys({ [s.key]: key });
  }
  const g = await ask(memo.token, memo.client, { grant_type: 'authorization_code', code, redirect_uri: back(), code_verifier: memo.verifier, ...resource(s) });
  const kept: Kept = { access: g.access_token, refresh: g.refresh_token, client: memo.client };
  await sql`insert into integrations (provider, secret, meta, status) values (${row(memo.id)}, ${encrypt(JSON.stringify(kept))}, ${sql.json({ key: s.key, token: memo.token, until: until(g) })}, 'connected')
    on conflict (provider) do update set secret = excluded.secret, meta = excluded.meta, status = 'connected', last_error = null, updated_at = now()`;
  await loadStoredKeys(true);
}

/** Forgets the sign-in here, and where the service allows it, ends it there too. */
export async function signOut(id: ServiceId) {
  const s = service(id), [r] = await sql`select secret from integrations where provider = ${row(id)} and secret is not null`;
  if (r && s.about) try {
    const kept = JSON.parse(decrypt(r.secret)) as Kept, { revocation_endpoint: end } = await jfetch<Meta>(s.about);
    if (end) await fetch(end, { method: 'POST', signal: AbortSignal.timeout(10_000), headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: kept.refresh ?? kept.access, client_id: kept.client.id, ...(kept.client.secret ? { client_secret: kept.client.secret } : {}) }) });
  } catch { /* it still ends here */ }
  await sql`update integrations set secret = null, status = 'disconnected', last_error = null, updated_at = now() where provider = ${row(id)}`;
  await loadStoredKeys(true);
}

const busy = new Map<ServiceId, Promise<string>>();
/** A token that works right now. It is renewed by itself when it is about to end. */
export function signinToken(id: ServiceId): Promise<string> {
  const p = busy.get(id) ?? renew(id).finally(() => busy.delete(id));
  busy.set(id, p);
  return p;
}
async function renew(id: ServiceId): Promise<string> {
  const s = service(id);
  for (let i = 0; i < 25; i++) {
    const [r] = await sql`select secret, meta from integrations where provider = ${row(id)} and status = 'connected' and secret is not null`;
    if (!r) throw new Error(`${s.name} is not connected. Press Sign in on its row in Connections`);
    const kept = JSON.parse(decrypt(r.secret)) as Kept, meta = r.meta as { token: string; until: number | null };
    if (!meta.until || meta.until > Date.now() + 60_000) return kept.access;
    // A renewal token works once, and the laptop and the online copy share this row. So one of them takes the row first; the other waits for its result.
    const [mine] = await sql`update integrations set meta = meta || ${sql.json({ lease: Date.now() })} where provider = ${row(id)} and coalesce((meta->>'lease')::bigint, 0) < ${Date.now() - 30_000} returning provider`;
    if (!mine) { await new Promise((ok) => setTimeout(ok, 600)); continue; }
    try {
      if (!kept.refresh) throw new Error('400 the sign-in ended');
      const g = await ask(meta.token, kept.client, { grant_type: 'refresh_token', refresh_token: kept.refresh, ...resource(s) });
      const next: Kept = { ...kept, access: g.access_token, refresh: g.refresh_token ?? kept.refresh };
      await sql`update integrations set secret = ${encrypt(JSON.stringify(next))}, meta = meta || ${sql.json({ until: until(g), lease: 0 })}, updated_at = now() where provider = ${row(id)}`;
      return next.access;
    } catch (e) {
      // The service refused, so asking again cannot help. A network fault leaves the sign-in as it is.
      const over = /^40[013] /.test(errMsg(e));
      await sql`update integrations set meta = meta || ${sql.json({ lease: 0 })}, status = ${over ? 'error' : 'connected'}, last_error = ${errMsg(e).slice(0, 300)} where provider = ${row(id)}`;
      if (over) { await loadStoredKeys(true); throw new Error(`The ${s.name} sign-in ended. Press Sign in on its row in Connections`); }
      throw e;
    }
  }
  throw new Error(`${s.name} is busy renewing its sign-in. Try again in a minute`);
}

/** The key pasted in Connections, or a token from the service's own sign-in. */
export async function access(id: ServiceId): Promise<{ key: string; token?: undefined } | { key?: undefined; token: string }> {
  const key = env(service(id).key);
  return key ? { key } : { token: await signinToken(id) };
}
/** Services whose sign-in ended and has to be done again. */
export const endedSignins = async () => new Set((await sql`select provider from integrations where provider like 'signin:%' and status = 'error'`).map((r) => String(r.provider).slice(7)));
