// Notes of a meeting. Two ways in: Fathom's note taker, which joins your calls by itself, and the recorder of this CRM, which
// understands Egyptian Arabic. Both give a text of what was said. The AI writes the notes from it.
import { sql } from './db';
import { env, has } from './env';
import { agentActor, logActivity, type Actor } from './activity';
import { jfetch } from './integrations/http';
import { askJson, gemini, MODEL, SPARE } from './llm';
import { notify } from './notify';
import { errMsg, TZ } from './util';

/** What the pages need to show the notes, for a query where the meetings are called m. */
export const NOTES_COLUMNS = () => sql`m.ai_notes, m.recording_url, m.transcript is not null heard, exists (select 1 from meeting_parts p where p.meeting_id = m.id and p.at < now() - interval '6 minutes') unfinished`;

export type Notes = { summary: string; decisions: string[]; wants: string[]; money: string | null; steps: { title: string; who: 'me' | 'them'; /** YYYY-MM-DD, when a day was said. */ due?: string | null }[] };
type Line = { who: string; text: string };
type Recording = { id: string; title: string; start: string; end?: string | null; link?: string | null; url?: string | null; emails: string[]; lines: Line[]; /** What the service itself wrote, for when the AI is away. */ own?: { summary?: string | null; steps?: string[] } };

const ME = agentActor('note-taker');
const LONG = 150_000; // letters, about three hours of talking
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim()).slice(0, 12) : []);

/** One line for each time somebody speaks. */
const written = (lines: Line[]) => lines.reduce<Line[]>((all, l) => { const last = all.at(-1); if (last?.who === l.who) last.text += ` ${l.text}`; else all.push({ ...l }); return all; }, []).map((l) => `${l.who}: ${l.text}`).join('\n');
const speakers = (text: string) => new Set([...text.matchAll(/^([^:\n]{1,60}):/gm)].map((m) => m[1].trim())).size;

const dayOf = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ }), plus = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const named = (day: string) => `${new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })} ${day}`;
/** A real day between the meeting and a year later, or nothing. */
const realDay = (v: unknown, from: string) => (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && plus(v, 0) === v && v >= from && v <= plus(from, 365) ? v : null);

async function askNotes(title: string, text: string, when: Date): Promise<Notes | null> {
  const day = dayOf(when);
  const r = await askJson<Partial<Notes>>(
    `You take notes in the meetings of Seif, a freelance web developer. "me" is Seif, "them" is the client or guest.
Write in the language they spoke: Egyptian Arabic in Arabic letters when they spoke Arabic, tech words in English.
Use only what was said. Never invent a price, a date or a promise. Leave a list empty when there is nothing for it.
Return {"summary": 2 to 5 sentences: what it was about and how it ended, "decisions": string[], "wants": string[] what the client wants or needs, "money": string or null, prices and budgets that were said, "steps": [{"title": short, starts with a verb, "who": "me" | "them", "due": "YYYY-MM-DD" when a day was said, otherwise null}]}`,
    `Meeting: ${title}\nIt was on ${named(day)}. The days after it: ${Array.from({ length: 14 }, (_, i) => named(plus(day, i + 1))).join(', ')}.\n\n${text.length > LONG ? `${text.slice(0, LONG / 2)}\n[…]\n${text.slice(-LONG / 2)}` : text}`, 'smart');
  if (typeof r?.summary !== 'string' || !r.summary.trim()) return null;
  const steps = (Array.isArray(r.steps) ? r.steps : []).filter((s) => typeof s?.title === 'string' && s.title.trim()).slice(0, 12)
    .map((s) => ({ title: s.title.trim(), who: s.who === 'them' ? 'them' as const : 'me' as const, due: realDay(s.due, day) }));
  return { summary: r.summary.trim(), decisions: strings(r.decisions), wants: strings(r.wants), money: typeof r.money === 'string' && r.money.trim() ? r.money.trim() : null, steps };
}
/** What Fathom wrote, without its headings and stars. */
const plain = (md: string) => md.replace(/^#+ .*$/gm, '').replace(/\*\*|__/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\n{2,}/g, '\n').trim();

/** Keeps the notes, makes follow-ups of what you promised, and tells you. */
async function keep(id: string, notes: Notes, first: boolean) {
  const [m] = await sql`update meetings set ai_notes = ${sql.json(notes)} where id = ${id} returning title, company_id`;
  if (!first) return;
  for (const s of notes.steps.filter((x) => x.who === 'me').slice(0, 6)) await sql`insert into followups (company_id, title, channel, due_at, note, created_by)
    values (${m.company_id}, ${s.title.slice(0, 200)}, 'other', greatest((coalesce(${s.due ?? null}::date, (now() at time zone ${TZ})::date + 1) + time '10:00') at time zone ${TZ}, now() + interval '1 hour'), ${`From the meeting: ${m.title ?? 'Meeting'}`}, 'Note taker')`;
  await logActivity(ME, `wrote the notes of: ${m.title ?? 'a meeting'}`, 'company', m.company_id ?? undefined);
  await notify({ kind: 'meeting', title: `Notes are ready: ${m.title ?? 'your meeting'}`, body: notes.summary.slice(0, 200), href: `/meetings?open=${id}` });
}

/** Also the button "Write the notes again". */
export async function writeNotes(id: string): Promise<Notes> {
  const [m] = await sql`select title, transcript, ai_notes, starts_at from meetings where id = ${id}`;
  if (!m?.transcript) throw new Error('There is no recording of this meeting');
  const notes = await askNotes(m.title ?? 'Meeting', m.transcript, m.starts_at ?? new Date());
  if (!notes) throw new Error('The AI did not answer. Try again in a minute. What was said is saved');
  await keep(id, notes, !m.ai_notes);
  return notes;
}

const sameLink = (l: string) => l.replace(/^https?:\/\//i, '').replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase();

async function saveRecording(r: Recording): Promise<boolean> {
  if ((await sql`select 1 from meetings where recording_id = ${r.id}`).length) return false;
  const link = r.link ? sameLink(r.link) : null, emails = r.emails.map((e) => e.trim().toLowerCase()).filter(Boolean);
  const byLink = sql`(m.link is not null and lower(split_part(split_part(regexp_replace(m.link, '^https?://', '', 'i'), '?', 1), '#', 1)) = ${link}::text)`, byGuest = sql`(lower(m.attendee_email) = any(${emails}::text[]))`;
  // The same link is often used every week, so the time has to fit as well.
  let [m] = await sql`select m.id from meetings m where not m.cancelled and m.recording_id is null and m.starts_at between ${r.start}::timestamptz - interval '12 hours' and ${r.start}::timestamptz + interval '12 hours'
    and (${byLink} or ${byGuest} or ((m.link is null or ${link}::text is null) and abs(extract(epoch from m.starts_at - ${r.start}::timestamptz)) < 900))
    order by ${byLink} desc nulls last, ${byGuest} desc nulls last, abs(extract(epoch from m.starts_at - ${r.start}::timestamptz)) limit 1`;
  if (!m) {
    const [ct] = emails.length ? await sql`select company_id, lower(email) email from contacts where lower(email) = any(${emails}::text[]) limit 1` : [];
    [m] = await sql`insert into meetings (company_id, title, starts_at, ends_at, link, attendee_email, source) values (${ct?.company_id ?? null}, ${r.title}, ${r.start}, ${r.end ?? null}, ${r.link ?? null}, ${ct?.email ?? emails[0] ?? null}, 'fathom') returning id`;
  }
  const text = written(r.lines);
  await sql`update meetings set recording_id = ${r.id}, recording_url = ${r.url ?? null}, transcript = ${text || null}, ends_at = coalesce(ends_at, ${r.end ?? null}), attended = case when attended is null and ${speakers(text) > 1} then true else attended end where id = ${m.id}`;
  const notes = (text ? await askNotes(r.title, text, new Date(r.start)) : null) ?? (r.own?.summary || r.own?.steps?.length ? { summary: plain(r.own.summary ?? '') || r.title, decisions: [], wants: [], money: null, steps: (r.own.steps ?? []).map((title) => ({ title, who: 'me' as const, due: null })) } : null);
  if (notes) await keep(m.id, notes, true);
  return true;
}

// ───── Fathom ─────
type Fathom = {
  recording_id: number; title: string; meeting_title: string | null; url: string; meeting_url: string | null; scheduled_start_time: string | null; recording_start_time: string; recording_end_time: string | null;
  calendar_invitees?: { email: string | null; is_external: boolean }[]; transcript?: { speaker: { display_name: string }; text: string }[] | null; default_summary?: { markdown_formatted: string | null } | null; action_items?: { description: string }[] | null;
};
async function fathom(query: Record<string, string>): Promise<{ items: Fathom[]; next_cursor: string | null }> {
  try { return await jfetch(`https://api.fathom.ai/external/v1/meetings?${new URLSearchParams(query)}`, { headers: { 'x-api-key': env('FATHOM_API_KEY')! }, timeoutMs: 40_000 }); }
  catch (e) {
    if (/^40[13] /.test(errMsg(e))) throw new Error('Fathom does not accept the key. Make a new one in Fathom, Settings, API Access');
    if (/^429 /.test(errMsg(e))) throw new Error('Fathom was asked too often. Try again in a minute');
    throw e;
  }
}
export async function fathomCheck() { const { items } = await fathom({}); return items.length; }

let readAt = 0;
/** Reads new recordings. By itself at most every five minutes. */
export async function syncNotes(force = false): Promise<{ read: number }> {
  if (!has('FATHOM_API_KEY') || (!force && Date.now() - readAt < 5 * 60_000)) return { read: 0 };
  readAt = Date.now();
  const query = { include_transcript: 'true', include_summary: 'true', include_action_items: 'true', created_after: new Date(Date.now() - 7 * 864e5).toISOString() };
  let read = 0, cursor: string | null = null;
  for (let page = 0; page < 5; page++) {
    const r = await fathom({ ...query, ...(cursor ? { cursor } : {}) });
    for (const x of r.items) {
      if (!x.transcript?.length && !x.default_summary?.markdown_formatted) continue; // Fathom is still working on it
      const saved = await saveRecording({
        id: `fathom:${x.recording_id}`, title: x.meeting_title || x.title || 'Meeting', start: x.scheduled_start_time ?? x.recording_start_time, end: x.recording_end_time, link: x.meeting_url, url: x.url,
        emails: (x.calendar_invitees ?? []).filter((i) => i.is_external && i.email).map((i) => i.email!), lines: (x.transcript ?? []).map((l) => ({ who: l.speaker?.display_name || 'Guest', text: l.text })),
        own: { summary: x.default_summary?.markdown_formatted, steps: (x.action_items ?? []).map((a) => a.description) },
      });
      if (saved) read++;
    }
    if (!(cursor = r.next_cursor)) break;
  }
  return { read };
}
/** A call has just ended and its notes are not here yet. */
export async function notesDue() {
  return has('FATHOM_API_KEY') && (await sql`select 1 from meetings where not cancelled and recording_id is null and attended is distinct from false and coalesce(ends_at, starts_at + interval '30 minutes') between now() - interval '3 hours' and now() limit 1`).length > 0;
}

// ───── The recorder of the CRM ─────
/** One piece of the sound, a few minutes long. Written down at once, so nothing is lost when the browser closes. */
export async function addPart(meetingId: string, part: number, sound: Buffer, mimeType: string) {
  const { text } = await gemini([
    { inlineData: { mimeType, data: sound.toString('base64') } },
    { text: 'This is a piece of a meeting of Seif, a web developer, with a client. Write down everything that is said, in the language it is spoken in: Egyptian Arabic in Arabic letters, English words in English. Start a new line each time somebody else speaks, with "Seif:" or "Client:" in front, or their name if you hear it. Only what is said. If nobody speaks, write only: (silence)' },
  ], { models: [MODEL, SPARE], limitMs: 90_000 });
  await sql`insert into meeting_parts (meeting_id, part, text) values (${meetingId}, ${part}, ${/^\W*silence\W*$/i.test(text) ? '' : text}) on conflict (meeting_id, part) do update set text = excluded.text`;
}
/** Joins the pieces and writes the notes. */
export async function finishRecording(meetingId: string, actor?: Actor) {
  const parts = await sql`select text from meeting_parts where meeting_id = ${meetingId} order by part`, text = parts.map((p) => p.text).filter(Boolean).join('\n');
  if (!text) throw new Error('Nothing was heard in this recording');
  const [m] = await sql`update meetings set transcript = ${text}, recording_id = coalesce(recording_id, ${`crm:${meetingId}`}), ends_at = least(coalesce(ends_at, now()), now()), attended = case when attended is null and ${speakers(text) > 1} then true else attended end where id = ${meetingId} returning title, company_id`;
  if (!m) throw new Error('Meeting not found');
  await sql`delete from meeting_parts where meeting_id = ${meetingId}`;
  if (actor) await logActivity(actor, `recorded: ${m.title ?? 'a meeting'}`, 'company', m.company_id ?? undefined);
  return writeNotes(meetingId);
}
