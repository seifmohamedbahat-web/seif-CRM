// Your own LinkedIn account: "Sign In with LinkedIn (OpenID Connect)" + "Share on LinkedIn".
// LinkedIn gives apps no way to send private messages or search for people, so those stay by hand.
import { appUrl, env, has } from '../env';
import { look, sql } from '../db';
import { decrypt, encrypt } from '../crypto';
import { jfetch } from './http';

export const linkedinConfigured = () => has('LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET');
export const linkedinRedirect = () => `${appUrl()}/api/linkedin/callback`;
type Meta = { sub: string; name: string; email?: string; expires: string };

export const authUrl = (state: string) =>
  'https://www.linkedin.com/oauth/v2/authorization?' + new URLSearchParams({ response_type: 'code', client_id: env('LINKEDIN_CLIENT_ID'), redirect_uri: linkedinRedirect(), state, scope: 'openid profile email w_member_social' });

export async function exchangeCode(code: string) {
  const t = await jfetch<{ access_token: string; expires_in: number }>('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: env('LINKEDIN_CLIENT_ID'), client_secret: env('LINKEDIN_CLIENT_SECRET'), redirect_uri: linkedinRedirect() }),
  });
  const who = await jfetch<{ sub: string; name: string; email?: string }>('https://api.linkedin.com/v2/userinfo', { headers: { authorization: `Bearer ${t.access_token}` } });
  const meta: Meta = { sub: who.sub, name: who.name, email: who.email, expires: new Date(Date.now() + t.expires_in * 1000).toISOString() };
  await sql`insert into integrations (provider, secret, meta, status, last_error) values ('linkedin', ${encrypt(t.access_token)}, ${sql.json(meta)}, 'connected', null)
    on conflict (provider) do update set secret = excluded.secret, meta = excluded.meta, status = 'connected', last_error = null, updated_at = now()`;
  return who.name;
}

export async function linkedinStatus(): Promise<{ connected: boolean; expired?: boolean; name?: string; email?: string; expires?: string }> {
  const [r] = await look`select meta, status from integrations where provider = 'linkedin'`;
  if (r?.status !== 'connected') return { connected: false };
  const m = r.meta as Meta;
  const expired = new Date(m.expires) < new Date();
  return { connected: !expired, expired, name: m.name, email: m.email, expires: m.expires };
}

/** Public text post on your profile. A link in the text becomes a normal clickable link. */
export async function publishLinkedIn(text: string) {
  const [r] = await sql`select secret, meta from integrations where provider = 'linkedin' and status = 'connected'`;
  if (!r?.secret) throw new Error('LinkedIn is not connected (Settings → Connectors).');
  const m = r.meta as Meta;
  if (new Date(m.expires) < new Date()) throw new Error('The LinkedIn sign-in expired. Press Reconnect in Settings → Connectors.');
  if (!text.trim()) throw new Error('The post is empty');
  const j = await jfetch<{ id: string }>('https://api.linkedin.com/v2/ugcPosts', {
    method: 'POST', headers: { authorization: `Bearer ${decrypt(r.secret)}`, 'content-type': 'application/json', 'x-restli-protocol-version': '2.0.0' },
    body: JSON.stringify({
      author: `urn:li:person:${m.sub}`, lifecycleState: 'PUBLISHED',
      specificContent: { 'com.linkedin.ugc.ShareContent': { shareCommentary: { text: text.slice(0, 3000) }, shareMediaCategory: 'NONE' } },
      visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' },
    }),
  });
  return { id: j.id, url: j.id ? `https://www.linkedin.com/feed/update/${j.id}` : undefined };
}
