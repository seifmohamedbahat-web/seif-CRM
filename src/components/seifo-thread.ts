'use client';
// One conversation with Seifo, shared by the chat window, the full page and the voice.
import { useSyncExternalStore } from 'react';
import { confirmToolAction } from '@/actions/admin';
import { asksNews } from '@/lib/wake';

export type Step = { tool: string; args: Record<string, unknown>; ok: boolean; result: unknown; confirm?: string };
export type Msg = { role: 'user' | 'assistant'; content: string; steps?: Step[] };

let msgs: Msg[] = [], session: string | null = null, busy = false;
const subs = new Set<() => void>(), NONE: Msg[] = [];
const tell = () => subs.forEach((f) => f());
const set = (next: Msg[]) => { msgs = next; tell(); };
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const thread = () => msgs;
export const useThread = () => useSyncExternalStore(sub, () => msgs, () => NONE);
export const useThinking = () => useSyncExternalStore(sub, () => busy, () => false);
const think = async <T,>(f: () => Promise<T>) => { busy = true; tell(); try { return await f(); } finally { busy = false; tell(); } };
export const add = (m: Msg) => set([...msgs, m]);

/** The news since it was last read on this device. Null for team members, who get a normal answer instead. */
export async function readNews(lang: 'ar-EG' | 'en-US' = 'ar-EG'): Promise<string | null> {
  const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
  const j = await fetch(`/api/news?${new URLSearchParams({ lang, since: get('seifo.news') ?? '' })}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) as { text: string; at: string } | null;
  if (j) try { localStorage.setItem('seifo.news', j.at); } catch { /* storage may be blocked */ }
  return j?.text ?? null;
}
export const langOf = (t: string) => (/[؀-ۿ]/.test(t) ? 'ar-EG' as const : 'en-US' as const);

/** Asks Seifo and gives the answer back. It is in the conversation as well. */
export async function askSeifo(text: string, voice: boolean): Promise<Msg | null> {
  const t = text.trim();
  if (!t || busy) return null;
  add({ role: 'user', content: t });
  return think(async () => {
    let answer: Msg;
    try {
      const news = asksNews(t) ? await readNews(langOf(t)) : null; // straight from the database: instant, and it needs no AI
      if (news) answer = { role: 'assistant', content: news };
      else {
        const r = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: msgs.map(({ role, content }) => ({ role, content })), sessionId: session, voice }) }), j = await r.json();
        if (!r.ok) throw new Error(j.error ?? 'Request failed');
        session = j.sessionId ?? session;
        answer = { role: 'assistant', content: j.reply, steps: j.steps };
      }
    } catch (e) { answer = { role: 'assistant', content: e instanceof Error ? e.message : 'Something went wrong' }; }
    add(answer);
    return answer;
  });
}

/** Steps that wait for a yes, in the last answer only. An old question is never answered by a new "yes". */
export const waiting = () => { const i = msgs.length - 1, j = msgs[i]?.steps?.findIndex((s) => s.confirm) ?? -1; return j < 0 ? null : { i, j, step: msgs[i].steps![j] }; };
const change = (i: number, j: number, f: (s: Step) => Step) => set(msgs.map((m, k) => (k === i ? { ...m, steps: m.steps?.map((s, n) => (n === j ? f(s) : s)) } : m)));
/** Runs a step the owner said yes to. The outcome goes into the conversation, so the next answer knows about it. */
export const confirmStep = (i: number, j: number) => think(async () => {
  const s = msgs[i]?.steps?.[j];
  if (!s?.confirm) return null;
  const r = await confirmToolAction(s.tool, s.args), out = r.ok ? `${s.confirm}: done.` : `${s.confirm}: ${r.error}`;
  change(i, j, (x) => ({ ...x, confirm: undefined, ok: r.ok, result: r.ok ? r.data ?? null : r.error }));
  add({ role: 'assistant', content: out });
  return { ok: r.ok, text: out };
});
export const dismissStep = (i: number, j: number) => change(i, j, (s) => ({ ...s, confirm: undefined, ok: false, result: 'Cancelled by you' }));
