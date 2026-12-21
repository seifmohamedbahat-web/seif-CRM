import { env, has, appUrl } from '../env';
import { sql } from '../db';
import { decrypt, encrypt } from '../crypto';
import { jfetch } from './http';
import { TZ } from '../util';

export const googleConfigured = () => has('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET');
export const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/youtube.upload',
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

export async function accessToken(): Promise<string> {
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

/** Sends one plain text email from the connected Gmail account. */
export async function sendGmail(m: { to: string; subject: string; text: string }) {
  if (/[\r\n]/.test(m.to)) throw new Error('Bad address');
  const raw = [`To: ${m.to}`, `Subject: =?UTF-8?B?${Buffer.from(m.subject).toString('base64')}?=`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', Buffer.from(m.text).toString('base64')].join('\r\n');
  return g<{ id: string }>('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', body: JSON.stringify({ raw: Buffer.from(raw).toString('base64url') }) });
}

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

// ───── Calendar + Meet ─────
type GEvent = { id: string; status: string; summary?: string; description?: string; hangoutLink?: string; htmlLink: string; start?: { dateTime?: string }; end?: { dateTime?: string }; attendees?: { email: string; self?: boolean }[] };
const CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

/** Creates a calendar event with a Google Meet link. Google emails the guest only when invite is true. */
export async function createMeetEvent(e: { title: string; start: string; end: string; notes?: string; guest?: string; invite: boolean }) {
  const ev = await g<GEvent>(`${CAL}?conferenceDataVersion=1&sendUpdates=${e.invite && e.guest ? 'all' : 'none'}`, {
    method: 'POST',
    body: JSON.stringify({
      summary: e.title, description: e.notes || undefined,
      start: { dateTime: e.start, timeZone: TZ }, end: { dateTime: e.end, timeZone: TZ },
      attendees: e.guest ? [{ email: e.guest }] : undefined,
      conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] },
    }),
  });
  return { id: ev.id, link: ev.hangoutLink ?? ev.htmlLink };
}
export const cancelEvent = (id: string, notify: boolean) => g(`${CAL}/${encodeURIComponent(id)}?sendUpdates=${notify ? 'all' : 'none'}`, { method: 'DELETE' });

/** Video meetings from your calendar (last 7 days to next 60). Personal events without a Meet link are left alone. */
export async function listMeetEvents(): Promise<{ id: string; title: string; start: string; end: string | null; link: string; guests: string[]; cancelled: boolean }[]> {
  const q = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', maxResults: '250', timeMin: new Date(Date.now() - 7 * 864e5).toISOString(), timeMax: new Date(Date.now() + 60 * 864e5).toISOString() });
  const j = await g<{ items: GEvent[] }>(`${CAL}?${q}`);
  return j.items.filter((e) => e.hangoutLink && e.start?.dateTime).map((e) => ({
    id: e.id, title: e.summary ?? 'Meeting', start: e.start!.dateTime!, end: e.end?.dateTime ?? null, link: e.hangoutLink!,
    guests: (e.attendees ?? []).filter((a) => !a.self).map((a) => a.email.toLowerCase()), cancelled: e.status === 'cancelled',
  }));
}

// ───── Sheets + Docs (only files this CRM creates) ─────
/** A new Google Sheet. Values are written RAW, so text from a lead can never run as a formula. */
export async function createSheet(title: string, rows: (string | number | null)[][]) {
  const s = await g<{ spreadsheetId: string; spreadsheetUrl: string }>('https://sheets.googleapis.com/v4/spreadsheets', { method: 'POST', body: JSON.stringify({ properties: { title } }) });
  await g(`https://sheets.googleapis.com/v4/spreadsheets/${s.spreadsheetId}/values/A1?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: rows.map((r) => r.map((c) => c ?? '')) }) });
  return s.spreadsheetUrl;
}
export async function createDoc(title: string, text: string) {
  const d = await g<{ documentId: string }>('https://docs.googleapis.com/v1/documents', { method: 'POST', body: JSON.stringify({ title }) });
  if (text.trim()) await g(`https://docs.googleapis.com/v1/documents/${d.documentId}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: [{ insertText: { location: { index: 1 }, text } }] }) });
  return `https://docs.google.com/document/d/${d.documentId}/edit`;
}
