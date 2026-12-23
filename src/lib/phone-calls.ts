// Seifo rings the owner: every day with yesterday's numbers, on Thursday with the week, on day 1 with the month. By phone with Bland, or for free as a notification that opens the CRM and talks.
import { look, sql } from './db';
import { has } from './env';
import { callResult, placeCall } from './integrations/bland';
import { tellLate } from './invoices';
import { notify } from './notify';
import { cairoToday } from './range';
import { monthOf, reportsOf, spokenReport, weekOf, writeDue, writeReport } from './reports';
import { getSettings, type Settings } from './settings';
import { plainError, TZ } from './util';

export type CallKind = 'daily' | 'weekly' | 'monthly';
/** A time on the clock in Cairo. Egypt has summer time, so the difference is looked up for that very day. */
export function cairoAt(day: string, time: string): Date {
  const want = Date.parse(`${day}T${time}:00Z`), off = (t: number) => Date.parse(`${new Date(t).toLocaleString('sv-SE', { timeZone: TZ }).replace(' ', 'T')}Z`) - t;
  const once = want - off(want); return new Date(want - off(once));
}
const MIN = 6e4, /** Vercel looks every 15 minutes and may be 15 late, so a call is ordered up to half an hour ahead for its exact minute. */ AHEAD = 31 * MIN, LATE = 90 * MIN;
/** Minutes to wait after a call nobody took. */
const AGAIN: Record<CallKind, number[]> = { daily: [60, 180, 240, 300], weekly: [15, 15], monthly: [15, 15] };

export function dueCalls(now: Date, c: Settings['calls']): { kind: CallKind; period: string; at: Date; until: Date }[] {
  const day = cairoToday(now), thursday = new Date(`${day}T12:00:00Z`).getUTCDay() === 4, first = day.endsWith('-01');
  return ([['daily', true, '23:00'], ['weekly', thursday, '23:59'], ['monthly', first, '23:59']] as const).filter(([k, today]) => today && c[k].on)
    .map(([kind, , end]) => ({ kind, period: day, at: cairoAt(day, c[kind].at), until: cairoAt(day, end) })).filter((x) => now.getTime() >= x.at.getTime() - AHEAD && now < x.until);
}

const HELLO: Record<CallKind, string> = { daily: 'أهلاً يا سيف، معاك سيفو. معايا أرقام امبارح.', weekly: 'أهلاً يا سيف، معاك سيفو. معايا تقرير الأسبوع.', monthly: 'أهلاً يا سيف، معاك سيفو. معايا تقرير الشهر.' };
const TITLE: Record<CallKind, string> = { daily: 'Seifo is calling with your day', weekly: 'Seifo is calling with your week', monthly: 'Seifo is calling with your month' };
/** The report of the right week or month. It is written now when it is not there yet. */
export async function textOf(k: CallKind, now = new Date()): Promise<string> {
  if (k === 'daily') return (await spokenReport('daily'))!;
  const today = cairoToday(now), day = k === 'weekly' ? today : `${new Date(Date.parse(`${today.slice(0, 7)}-01T12:00:00Z`) - 864e5).toISOString().slice(0, 10)}`, want = (k === 'weekly' ? weekOf(day) : monthOf(day)).from;
  return (await reportsOf(k, 3)).find((r) => r.from === want)?.spoken ?? (await writeReport(k, day)).spoken;
}
export const costThisMonth = async (now = new Date()) => Number((await sql`select coalesce(sum(price), 0)::float n from phone_calls where to_char(starts_at at time zone ${TZ}, 'YYYY-MM') = ${cairoToday(now).slice(0, 7)}`)[0].n);

/** Asks Bland how the ordered calls ended. */
export async function settle(now = new Date()) {
  await sql`update phone_calls set state = 'refused', error = coalesce(error, 'The order never reached Bland') where state = 'placing' and created_at < now() - interval '10 minutes'`;
  for (const c of await sql`select id, call_id, starts_at from phone_calls where state = 'placed' and starts_at < ${new Date(now.getTime() - 2 * MIN)} and call_id is not null limit 10`) try {
    const r = await callResult(c.call_id); if (r) await sql`update phone_calls set state = ${r.state}, price = ${r.price}, error = ${r.error}, recording_url = ${r.recording}, transcript = ${r.transcript}, summary = ${r.summary}, seconds = ${r.seconds} where id = ${c.id}`;
    else if (now.getTime() - new Date(c.starts_at).getTime() > 60 * MIN) await sql`update phone_calls set state = 'missed', error = 'Bland never said how it ended' where id = ${c.id}`;
  } catch (e) { console.error('bland:', plainError(e)); }
  // The recording is ready a little after the call.
  for (const c of await sql`select id, call_id from phone_calls where state = 'answered' and call_id is not null and recording_url is null and starts_at between ${new Date(now.getTime() - 1440 * MIN)} and ${now} limit 5`) try {
    const r = await callResult(c.call_id); if (r?.recording) await sql`update phone_calls set recording_url = ${r.recording}, transcript = coalesce(transcript, ${r.transcript}), summary = coalesce(summary, ${r.summary}) where id = ${c.id}`;
  } catch (e) { console.error('bland:', plainError(e)); }
}
async function order(kind: CallKind | 'now', period: string, attempt: number, at: Date | null, talk: CallKind, s: Settings): Promise<{ ok: boolean; error?: string }> {
  const [mine] = await sql`insert into phone_calls (kind, period, attempt, starts_at) values (${kind}, ${period}, ${attempt}, ${at ?? new Date()}) on conflict (kind, period, attempt) do nothing returning id`;
  if (!mine) return { ok: false, error: 'This call was already ordered' };
  try {
    const id = await placeCall({ to: s.calls.number || s.brand.phone, first: HELLO[talk], text: await textOf(talk, at ?? undefined), minutes: s.calls.maxMinutes, at: at ?? undefined });
    await sql`update phone_calls set state = 'placed', call_id = ${id} where id = ${mine.id}`; return { ok: true };
  } catch (e) { const error = plainError(e).slice(0, 300); await sql`update phone_calls set state = 'refused', error = ${error} where id = ${mine.id}`; return { ok: false, error }; }
}

/** Looks at the clock. May run as often as it likes, on two servers at once: the table decides who calls. */
export async function ring(now = new Date()) {
  const s = await getSettings(), due = dueCalls(now, s.calls); await settle(now);
  for (const p of due) {
    const calls = await sql`select attempt, state, starts_at from phone_calls where kind = ${p.kind} and period = ${p.period} order by attempt`, last = calls.at(-1);
    if (calls.some((c) => ['placing', 'placed', 'answered', 'rung'].includes(c.state))) continue;
    const phone = s.calls.phone && has('BLAND_API_KEY') && !calls.some((c) => c.state === 'refused') && (await costThisMonth(now)) < s.calls.monthlyCap;
    if (phone && last) {
      const gap = AGAIN[p.kind][calls.length - 1]; if (gap === undefined || now.getTime() < new Date(last.starts_at).getTime() + gap * MIN) continue;
      await order(p.kind, p.period, calls.length + 1, now, p.kind, s);
    } else if (phone && now.getTime() <= p.at.getTime() + LATE) await order(p.kind, p.period, 1, p.at > now ? p.at : now, p.kind, s);
    else if (!phone && !calls.some((c) => c.state === 'missed') && now >= p.at && now.getTime() <= p.at.getTime() + LATE) {
      const [mine] = await sql`insert into phone_calls (kind, period, attempt, state, starts_at) values (${p.kind}, ${p.period}, 0, 'rung', ${now}) on conflict do nothing returning id`;
      if (mine) await notify({ kind: 'agent', title: TITLE[p.kind], body: 'Open it to listen.', href: `/dashboard?call=${p.kind}`, personal: true });
    }
  }
}
/** The owner pressed "Call my phone now". */
export async function callNow(talk: CallKind = 'daily') {
  const s = await getSettings(); if (!has('BLAND_API_KEY')) throw new Error('Connect Bland first, in Connectors');
  if ((await costThisMonth()) >= s.calls.monthlyCap) throw new Error('This month already cost what you allowed. Raise the limit first');
  const r = await order('now', new Date().toISOString(), 1, null, talk, s); if (!r.ok) throw new Error(r.error); return { calling: s.calls.number || s.brand.phone };
}
export const lastCalls = async () => (await look`select id::text, kind, state, starts_at at, price::float price, error from phone_calls order by starts_at desc limit 8`).map((c) => ({ ...c })) as unknown as { id: string; kind: string; state: string; at: string; price: number | null; error: string | null }[];

export type Call = { id: string; kind: CallKind | 'now' | 'talk'; state: string; at: string; price: number | null; error: string | null; seconds: number | null; summary: string | null; transcript: string | null; recorded: boolean };
export const callHistory = async (most = 200) => (await look`select id::text, kind, state, starts_at at, price::float price, error, seconds, summary, transcript, recording_url is not null recorded from phone_calls order by starts_at desc limit ${most}`) as unknown as Call[];
export const recordingOf = async (id: string) => (/^\d+$/.test(id) ? ((await sql`select recording_url from phone_calls where id = ${id}`)[0]?.recording_url as string | undefined) ?? null : null);
/** A talk by voice inside the CRM. Only its words are kept, no sound. */
export async function saveTalk(turns: { role: 'user' | 'assistant'; content: string }[], seconds: number) {
  if (!turns.some((t) => t.role === 'user' && t.content.trim())) return;
  const s = Math.max(1, Math.min(7200, Math.round(seconds) || 1)), text = turns.filter((t) => t.content.trim()).map((t) => `${t.role === 'user' ? 'Seif' : 'Seifo'}: ${t.content.trim()}`).join('\n').slice(0, 40_000);
  await sql`insert into phone_calls (kind, period, attempt, state, starts_at, seconds, transcript) values ('talk', ${crypto.randomUUID()}, 1, 'answered', ${new Date(Date.now() - s * 1000)}, ${s}, ${text})`;
}

/** Everything that runs by the clock, every quarter of an hour. */
export async function tick(now = new Date()) {
  const out: Record<string, unknown> = {}, step = async (n: string, f: () => Promise<unknown>) => { try { out[n] = (await f()) ?? 'ok'; } catch (e) { out[n] = { error: plainError(e) }; } };
  await step('reports', () => writeDue(now)); await step('calls', () => ring(now)); await step('invoices', () => tellLate());
  return out;
}
