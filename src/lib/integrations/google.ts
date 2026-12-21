import { env, has, appUrl } from '../env';
import { sql } from '../db';
import { decrypt, encrypt } from '../crypto';
import { jfetch } from './http';

export const googleConfigured = () => has('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET');
export const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'openid', 'email',
];
export const redirectUri = () => `${appUrl()}/api/google/callback`;

export const authUrl = (state: string) =>
  'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: env('GOOGLE_CLIENT_ID'), redirect_uri: redirectUri(), response_type: 'code', scope: SCOPES.join(' '),
    access_type: 'offline', prompt: 'consent', state,
  });

export async function exchangeCode(code: string) {
  const j = await jfetch<{ refresh_token?: string; access_token: string }>('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), redirect_uri: redirectUri(), grant_type: 'authorization_code' }),
  });
  const who = await jfetch<{ email: string }>('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { authorization: `Bearer ${j.access_token}` } });
  if (!j.refresh_token) throw new Error('Google did not return a refresh token. Remove the app from your Google account permissions and connect again.');
  await sql`insert into integrations (provider, secret, meta, status, last_error) values ('google', ${encrypt(j.refresh_token)}, ${sql.json({ email: who.email })}, 'connected', null)
    on conflict (provider) do update set secret = excluded.secret, meta = excluded.meta, status = 'connected', last_error = null, updated_at = now()`;
  return who.email;
}

export async function googleStatus(): Promise<{ connected: boolean; email?: string }> {
  const [r] = await sql`select meta, status from integrations where provider = 'google'`;
  return r?.status === 'connected' ? { connected: true, email: (r.meta as { email?: string })?.email } : { connected: false };
}

async function accessToken(): Promise<string> {
  const [r] = await sql`select secret from integrations where provider = 'google' and status = 'connected'`;
  if (!r?.secret) throw new Error('Google is not connected (Settings → Connections).');
  const j = await jfetch<{ access_token: string }>('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), refresh_token: decrypt(r.secret), grant_type: 'refresh_token' }),
  });
  return j.access_token;
}
const g = async <T>(url: string, init: RequestInit = {}) =>
  jfetch<T>(url, { ...init, headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });

export async function createDriveFolder(name: string, parent?: string) {
  const j = await g<{ id: string; webViewLink: string }>('https://www.googleapis.com/drive/v3/files?fields=id,webViewLink', {
    method: 'POST', body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: parent ? [parent] : undefined }),
  });
  return j;
}

export const listDrive = async (q = "trashed = false") =>
  (await g<{ files: { id: string; name: string; mimeType: string; webViewLink?: string; modifiedTime: string }[] }>(
    `https://www.googleapis.com/drive/v3/files?pageSize=50&orderBy=modifiedTime desc&fields=files(id,name,mimeType,webViewLink,modifiedTime)&q=${encodeURIComponent(q)}`)).files;

/** Replies from known lead emails (read-only Gmail). */
export async function gmailRepliesFrom(emails: string[], newerThanDays = 7) {
  if (!emails.length) return [];
  const q = `(${emails.map((e) => `from:${e}`).join(' OR ')}) newer_than:${newerThanDays}d`;
  const list = await g<{ messages?: { id: string }[] }>(`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=25&q=${encodeURIComponent(q)}`);
  const out: { id: string; from: string; subject: string; body: string }[] = [];
  for (const m of list.messages ?? []) {
    const d = await g<{ payload: { headers: { name: string; value: string }[]; body?: { data?: string }; parts?: { mimeType: string; body?: { data?: string } }[] }; snippet: string }>(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=full`);
    const h = (n: string) => d.payload.headers.find((x) => x.name.toLowerCase() === n)?.value ?? '';
    const part = d.payload.parts?.find((p) => p.mimeType === 'text/plain')?.body?.data ?? d.payload.body?.data;
    out.push({ id: m.id, from: h('from'), subject: h('subject'), body: part ? Buffer.from(part, 'base64url').toString('utf8') : d.snippet });
  }
  return out;
}
