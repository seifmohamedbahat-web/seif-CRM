// The rest of the owner's Google: every email, contacts, tasks, the whole calendar, and writing in Docs and Sheets. For the owner alone.
import { errMsg, TZ } from '../util';
import { g, readDrive, searchDrive, sendGmail } from './google';

const MAIL = 'https://gmail.googleapis.com/gmail/v1/users/me', CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events', TASKS = 'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks';
type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[] };
type Mail = { id: string; threadId: string; internalDate: string; snippet: string; payload: Part & { headers: { name: string; value: string }[] } };
/** A sign-in from before these permissions still works for everything it had. */
const life = <T>(url: string, init?: RequestInit) => g<T>(url, init).catch((e) => { if (/insufficient|scope/i.test(errMsg(e))) throw new Error('Google has not allowed this yet. Press Connect Google again in Connectors and tick every box.'); throw e; });
const head = (m: Mail, n: string) => m.payload.headers.find((h) => h.name.toLowerCase() === n)?.value ?? '';
const decode = (d?: string) => (d ? Buffer.from(d, 'base64url').toString('utf8') : '');
const find = (p: Part, type: string): string => (p.mimeType === type && p.body?.data ? decode(p.body.data) : (p.parts ?? []).map((x) => find(x, type)).find(Boolean) ?? '');
const plain = (html: string) => html.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
const when = (ms: number) => new Date(ms).toLocaleString('sv-SE', { timeZone: TZ }).slice(0, 16);

export type Letter = { id: string; from: string; subject: string; at: string; text: string };
async function letter(id: string, long: number): Promise<Letter & { thread: string; messageId: string; replyTo: string }> {
  if (!/^\w+$/.test(id)) throw new Error('Use the id from search_email');
  const m = await life<Mail>(`${MAIL}/messages/${id}?format=full`), text = find(m.payload, 'text/plain') || plain(find(m.payload, 'text/html')) || decode(m.payload.body?.data) || m.snippet;
  return { id: m.id, from: head(m, 'from'), subject: head(m, 'subject'), at: when(Number(m.internalDate)), text: text.slice(0, long), thread: m.threadId, messageId: head(m, 'message-id'), replyTo: head(m, 'reply-to') || head(m, 'from') };
}
export async function searchMail(q: string, most = 10, long = 300): Promise<Letter[]> {
  const l = (await life<{ messages?: { id: string }[] }>(`${MAIL}/messages?maxResults=${most}&q=${encodeURIComponent(q)}`)).messages ?? [];
  return Promise.all(l.map(async (m) => { const { id, from, subject, at, text } = await letter(m.id, long); return { id, from, subject, at, text }; }));
}
export async function readMail(id: string): Promise<Letter> { const { from, subject, at, text } = await letter(id, 8000); return { id, from, subject, at, text }; }

/** One plain address. A line break could smuggle a second one in. */
export function oneAddress(s: string): string {
  const a = (/<([^<>]+)>\s*$/.exec(s)?.[1] ?? s).trim();
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(a)) throw new Error('Give one full email address');
  return a;
}
export async function writeMail(to: string, subject: string, text: string) {
  if (!text.trim()) throw new Error('The email is empty');
  const address = oneAddress(to); await sendGmail({ to: address, subject: subject.replace(/[\r\n]+/g, ' ').slice(0, 200), text }); return { sent_to: address };
}
export async function answerMail(id: string, text: string) {
  if (!text.trim()) throw new Error('The answer is empty');
  const m = await letter(id, 10), to = oneAddress(m.replyTo), mid = /^<[^<>\s]+>$/.test(m.messageId) ? m.messageId : null;
  await sendGmail({ to, subject: (/^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`).replace(/[\r\n]+/g, ' '), text, threadId: m.thread, headers: mid ? { 'In-Reply-To': mid, References: mid } : {} }); return { sent_to: to };
}
const LABELS: Record<string, object> = { archive: { removeLabelIds: ['INBOX'] }, read: { removeLabelIds: ['UNREAD'] }, unread: { addLabelIds: ['UNREAD'] }, star: { addLabelIds: ['STARRED'] } };
export async function mailAction(id: string, action: string) {
  if (!/^\w+$/.test(id)) throw new Error('Use the id from search_email');
  if (action === 'trash') { await life(`${MAIL}/messages/${id}/trash`, { method: 'POST' }); return { done: 'In the bin. Google empties it after 30 days' }; }
  if (!Object.hasOwn(LABELS, action)) throw new Error('Use archive, read, unread, star or trash');
  await life(`${MAIL}/messages/${id}/modify`, { method: 'POST', body: JSON.stringify(LABELS[action]) }); return { done: action };
}

export async function contacts(name: string) {
  const l = await life<{ results?: { person: { names?: { displayName: string }[]; emailAddresses?: { value: string }[]; phoneNumbers?: { value: string }[] } }[] }>(`https://people.googleapis.com/v1/people:searchContacts?pageSize=10&readMask=names,emailAddresses,phoneNumbers&query=${encodeURIComponent(name)}`);
  return (l.results ?? []).map(({ person: p }) => ({ name: p.names?.[0]?.displayName ?? '', emails: (p.emailAddresses ?? []).map((e) => e.value), phones: (p.phoneNumbers ?? []).map((e) => e.value) }));
}
export async function tasks(a: { action: string; title?: string; due?: string; id?: string }) {
  if (a.action === 'list') return ((await life<{ items?: { id: string; title: string; due?: string; notes?: string }[] }>(`${TASKS}?showCompleted=false&maxResults=50`)).items ?? []).map((t) => ({ id: t.id, title: t.title, ...(t.due && { due: t.due.slice(0, 10) }), ...(t.notes && { notes: t.notes.slice(0, 200) }) }));
  if (a.action === 'add') { if (!a.title?.trim()) throw new Error('What is the task?'); if (a.due && !/^\d{4}-\d\d-\d\d$/.test(a.due)) throw new Error('Give the date as YYYY-MM-DD'); const t = await life<{ id: string }>(TASKS, { method: 'POST', body: JSON.stringify({ title: a.title, ...(a.due && { due: `${a.due}T00:00:00.000Z` }) }) }); return { added: a.title, id: t.id }; }
  if (a.action === 'done' && a.id && /^[\w-]+$/.test(a.id)) { await life(`${TASKS}/${a.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'completed' }) }); return { done: true }; }
  throw new Error('Use list, add with a title, or done with the id from the list');
}

type Ev = { id: string; summary?: string; location?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string }; attendees?: { email: string; self?: boolean }[]; hangoutLink?: string };
const time = (t?: { dateTime?: string; date?: string }) => (t?.dateTime ? when(Date.parse(t.dateTime)) : t?.date ?? '');
/** "2026-12-28 16:00" is a time in Cairo. */
const local = (s: string) => { const m = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)/.exec(s); if (!m) throw new Error('Give the time as YYYY-MM-DD HH:MM'); return `${m[1]}T${m[2]}:00`; };
export async function calendar(a: { action: string; from?: string; days?: number; words?: string; id?: string; title?: string; start?: string; end?: string; place?: string }) {
  if (a.action === 'list') {
    const from = a.from ? Date.parse(`${a.from.slice(0, 10)}T00:00:00+02:00`) : Date.now(), q = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', maxResults: '40', timeMin: new Date(from).toISOString(), timeMax: new Date(from + Math.min(Math.max(a.days ?? 7, 1), 366) * 864e5).toISOString(), ...(a.words && { q: a.words }) });
    return ((await life<{ items?: Ev[] }>(`${CAL}?${q}`)).items ?? []).map((e) => ({ id: e.id, title: e.summary ?? '', start: time(e.start), end: time(e.end), ...(e.location && { place: e.location }), guests: (e.attendees ?? []).filter((x) => !x.self).map((x) => x.email) }));
  }
  const hour = (s: string) => new Date(Date.parse(`${s}Z`) + 36e5).toISOString().slice(0, 19), span = () => { const s = local(a.start ?? ''); return { start: { dateTime: s, timeZone: TZ }, end: { dateTime: a.end ? local(a.end) : hour(s), timeZone: TZ } }; };
  if (a.action === 'add') { if (!a.title?.trim()) throw new Error('What is it called?'); await life(`${CAL}?sendUpdates=none`, { method: 'POST', body: JSON.stringify({ summary: a.title, location: a.place, ...span() }) }); return { added: a.title, at: a.start }; }
  if (!a.id || !/^[\w-]+$/.test(a.id)) throw new Error('Use the id from the list');
  if (a.action === 'move') { await life(`${CAL}/${a.id}?sendUpdates=all`, { method: 'PATCH', body: JSON.stringify(span()) }); return { moved_to: a.start }; }
  if (a.action === 'cancel') { await life(`${CAL}/${a.id}?sendUpdates=all`, { method: 'DELETE' }); return { cancelled: true }; }
  throw new Error('Use list, add, move or cancel');
}

/** Adds text at the end of a Doc, or one row at the end of a Sheet. Nothing that is there is changed. */
export async function addToFile(file: string, text: string) {
  const id = /\/d\/([\w-]{20,})/.exec(file)?.[1] ?? (/^[\w-]{25,}$/.test(file) ? file : (await searchDrive(file))[0]?.id);
  if (!id) throw new Error(`No file in Google Drive fits “${file}”`);
  const f = await life<{ name: string; mimeType: string }>(`https://www.googleapis.com/drive/v3/files/${id}?fields=name,mimeType`);
  if (/document$/.test(f.mimeType)) await life(`https://docs.googleapis.com/v1/documents/${id}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: [{ insertText: { endOfSegmentLocation: {}, text: `\n${text}` } }] }) });
  else if (/spreadsheet$/.test(f.mimeType)) await life(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values/A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', body: JSON.stringify({ values: text.split('\n').map((l) => l.split(/\t|\s*\|\s*/)) }) });
  else throw new Error('Only a Google Doc or a Google Sheet can be written in');
  return { added_to: f.name };
}
export { readDrive };
