import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { env, has, appUrl } from '../env';
import { isLocal } from '../local';
import { look, sql } from '../db';
import { decrypt, encrypt } from '../crypto';
import { jfetch } from './http';
import { errMsg, plainError, TZ } from '../util';

export const googleConfigured = () => has('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET');
/** The file Google gives with "Download JSON" when you create the client, so nothing has to be copied. The newest one in Downloads, on your own computer only. */
export function googleFile(): string | null {
  if (!isLocal()) return null;
  const dir = join(homedir(), 'Downloads');
  try { return readdirSync(dir).filter((f) => /^client_secret.*\.json$/i.test(f)).map((f) => join(dir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ?? null; } catch { return null; }
}
export function readGoogleFile(): { GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string } {
  const file = googleFile();
  if (!file) throw new Error('There is no file from Google in Downloads. Press "Download JSON" in Google first.');
  const j = JSON.parse(readFileSync(file, 'utf8')) as Record<'web' | 'installed', { client_id?: string; client_secret?: string; redirect_uris?: string[] } | undefined>;
  const c = j.web ?? j.installed;
  if (!c?.client_id || !c.client_secret) throw new Error('The file from Google has no client secret in it. In Google open the client, add a secret, and download it again.');
  if (j.web && !c.redirect_uris?.includes(redirectUri())) throw new Error(`In Google open this client and add ${redirectUri()} to "Authorized redirect URIs", then download the file again.`);
  return { GOOGLE_CLIENT_ID: c.client_id, GOOGLE_CLIENT_SECRET: c.client_secret };
}
export const SCOPES = [
  'https://www.googleapis.com/auth/drive', // finds, reads and writes your documents, sheets and files
  'https://www.googleapis.com/auth/gmail.modify', // reads, sends, sorts and bins emails. It cannot delete one for good
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/tasks',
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
  const j = await jfetch<{ refresh_token?: string; access_token: string; scope?: string }>('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), redirect_uri: redirectUri(), grant_type: 'authorization_code' }),
  });
  // Google shows the permissions as empty boxes. Without them the sign-in looks connected, but nothing can be sent or read.
  const got = (j.scope ?? '').split(' ');
  if (SCOPES.some((s) => s.startsWith('https:') && !got.includes(s))) throw new Error('Google did not give every permission. Press Connect Google again and tick "Select all" on the last page.');
  const who = await jfetch<{ email: string }>('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { authorization: `Bearer ${j.access_token}` } });
  if (!j.refresh_token) throw new Error('Google did not return a refresh token. Remove the app from your Google account permissions and connect again.');
  await sql`insert into integrations (provider, secret, meta, status, last_error) values ('google', ${encrypt(j.refresh_token)}, ${sql.json({ email: who.email })}, 'connected', null)
    on conflict (provider) do update set secret = excluded.secret, meta = excluded.meta, status = 'connected', last_error = null, updated_at = now()`;
  return who.email;
}

export async function googleStatus(): Promise<{ connected: boolean; email?: string; ended?: boolean }> {
  const [r] = await look`select meta, status from integrations where provider = 'google'`;
  return r?.status === 'connected' ? { connected: true, email: (r.meta as { email?: string })?.email } : { connected: false, ended: r?.status === 'ended' };
}

export async function accessToken(): Promise<string> {
  const [r] = await sql`select secret from integrations where provider = 'google' and status = 'connected'`;
  if (!r?.secret) throw new Error('Google is not connected (Settings → Connectors).');
  const j = await jfetch<{ access_token: string }>('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), refresh_token: decrypt(r.secret), grant_type: 'refresh_token' }),
  }).catch(async (e) => {
    // Google ends a sign-in after 7 days while its app is in "Testing", or when you remove the app. Only a new sign-in helps then.
    if (!/invalid_grant/.test(errMsg(e))) throw e;
    await sql`update integrations set status = 'ended', last_error = 'Google ended this sign-in', updated_at = now() where provider = 'google'`;
    throw new Error('Google ended the sign-in. Press Connect Google again in Connectors.');
  });
  return j.access_token;
}
export const g = async <T>(url: string, init: RequestInit = {}) =>
  jfetch<T>(url, { ...init, headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });

/** Asks every part of Google for a real answer, so one that is switched off in the Google project is named instead of hiding behind the others. */
export async function googleCheck(): Promise<{ name: string; ok: boolean; why?: string }[]> {
  const authorization = `Bearer ${await accessToken()}`;
  // A file that does not exist is a real answer from Docs and Sheets: the part works and the sign-in is accepted.
  const parts: [name: string, url: string, missing?: true][] = [
    ['Gmail', 'https://gmail.googleapis.com/gmail/v1/users/me/profile'], ['Calendar and Meet', `${CAL}?maxResults=1`],
    ['Drive', 'https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id)'], ['Docs', 'https://docs.googleapis.com/v1/documents/none', true],
    ['Sheets', 'https://sheets.googleapis.com/v4/spreadsheets/none', true], ['YouTube', 'https://www.googleapis.com/youtube/v3/channels?part=id&mine=true'],
    ['Contacts', 'https://people.googleapis.com/v1/people/me/connections?personFields=names&pageSize=1'], ['Tasks', 'https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=1'],
  ];
  return Promise.all(parts.map(async ([name, url, missing]) => {
    try { await jfetch(url, { headers: { authorization } }); return { name, ok: true }; }
    catch (e) { return missing && /^404 /.test(errMsg(e)) ? { name, ok: true } : { name, ok: false, why: plainError(e) }; }
  }));
}

export async function createDriveFolder(name: string, parent?: string) {
  const j = await g<{ id: string; webViewLink: string }>('https://www.googleapis.com/drive/v3/files?fields=id,webViewLink', {
    method: 'POST', body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: parent ? [parent] : undefined }),
  });
  return j;
}

export const listDrive = async (q = "trashed = false") =>
  (await g<{ files: { id: string; name: string; mimeType: string; webViewLink?: string; modifiedTime: string }[] }>(
    `https://www.googleapis.com/drive/v3/files?pageSize=50&orderBy=modifiedTime desc&fields=files(id,name,mimeType,webViewLink,modifiedTime)&q=${encodeURIComponent(q)}`)).files ?? [];

/** Files whose name or words fit, newest first. */
export const searchDrive = (words: string) => { const w = words.replace(/[\\']/g, '\\$&'); return listDrive(`trashed = false and (name contains '${w}' or fullText contains '${w}')`); };
const AS_TEXT: Record<string, string> = { 'application/vnd.google-apps.document': 'text/plain', 'application/vnd.google-apps.spreadsheet': 'text/csv', 'application/vnd.google-apps.presentation': 'text/plain' };
/** What a file says: Docs, Slides and the first sheet of Sheets as text. A PDF or a picture comes as it is, for the AI to read. */
export async function readDrive(id: string) {
  const at = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`, f = await g<{ name: string; mimeType: string; webViewLink?: string; size?: string }>(`${at}?fields=name,mimeType,webViewLink,size`), as = AS_TEXT[f.mimeType], look = /pdf$|^image\//.test(f.mimeType);
  if (!as && !look && !/^text\/|json$/.test(f.mimeType)) throw new Error(`A file of this kind cannot be read here. Open it: ${f.webViewLink ?? f.name}`);
  if (Number(f.size ?? 0) > 15_000_000) throw new Error('The file is too big to read here (15 MB at most)');
  const r = await fetch(as ? `${at}/export?mimeType=${encodeURIComponent(as)}` : `${at}?alt=media`, { headers: { authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`Google could not give this file (${r.status})`);
  return { name: f.name, link: f.webViewLink, ...(look ? { raw: { mimeType: f.mimeType, data: Buffer.from(await r.arrayBuffer()).toString('base64') } } : { text: (await r.text()).slice(0, 20_000) }) };
}

const word = (t: string) => `=?UTF-8?B?${Buffer.from(t).toString('base64')}?=`;
/** Sends one plain text email from the connected Gmail account. */
export async function sendGmail(m: { to: string; subject: string; text: string; from?: { name: string; address: string }; headers?: Record<string, string>; /** The conversation it answers. */ threadId?: string }) {
  const head = [...(m.from ? [`From: ${word(m.from.name)} <${m.from.address}>`] : []), `To: ${m.to}`, `Subject: ${word(m.subject)}`, ...Object.entries(m.headers ?? {}).map(([k, v]) => `${k}: ${v}`), 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64'];
  if (head.some((h) => /[\r\n]/.test(h))) throw new Error('Bad address');
  const raw = [...head, '', Buffer.from(m.text).toString('base64').replace(/.{76}(?=.)/g, '$&\r\n')].join('\r\n');
  return g<{ id: string }>('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', body: JSON.stringify({ raw: Buffer.from(raw).toString('base64url'), ...(m.threadId && { threadId: m.threadId }) }) });
}

type GMail = { payload: { headers: { name: string; value: string }[]; body?: { data?: string }; parts?: { mimeType: string; body?: { data?: string } }[] }; snippet: string };
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
const findMail = async (q: string) => (await g<{ messages?: { id: string }[] }>(`${GMAIL}?maxResults=50&q=${encodeURIComponent(q)}`)).messages ?? [];
const headerOf = (d: GMail, n: string) => d.payload.headers.find((x) => x.name.toLowerCase() === n)?.value ?? '';

/** Addresses Gmail could not deliver to this week. */
export async function gmailBounces(): Promise<string[]> {
  const out: string[] = [];
  for (const m of await findMail('from:mailer-daemon -subject:delay newer_than:7d')) out.push(...headerOf(await g<GMail>(`${GMAIL}/${m.id}?format=metadata&metadataHeaders=X-Failed-Recipients`), 'x-failed-recipients').toLowerCase().split(/[\s,]+/).filter(Boolean));
  return out;
}

/** Replies from known lead emails (read-only Gmail). */
export async function gmailRepliesFrom(emails: string[], newerThanDays = 7) {
  const found: { id: string }[] = [];
  // Gmail refuses a search that is too long, so the addresses go in groups.
  for (let i = 0; i < emails.length; i += 40) found.push(...await findMail(`(${emails.slice(i, i + 40).map((e) => `from:${e}`).join(' OR ')}) newer_than:${newerThanDays}d`));
  const out: { id: string; from: string; subject: string; body: string }[] = [];
  for (const m of found) {
    const d = await g<GMail>(`${GMAIL}/${m.id}?format=full`);
    const h = (n: string) => headerOf(d, n);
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
