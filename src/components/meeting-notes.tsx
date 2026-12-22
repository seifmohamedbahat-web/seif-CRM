'use client';
import { useState, useTransition } from 'react';
import type { Notes } from '@/lib/meeting-notes';
import { finishRecordingAction, transcriptAction, writeNotesAction } from '@/actions/work';
import { ActionButton } from './action';
import { useToast } from './toast';

export type WithNotes = { id: string; ai_notes: Notes | null; recording_url: string | null; heard: boolean; /** The browser closed before the recording was finished. */ unfinished?: boolean };

const List = ({ title, items }: { title: string; items: string[] }) => (items.length ? <div><h4 className="text-xs text-white/55">{title}</h4><ul className="mt-1 list-disc space-y-0.5 ps-4 text-white/85">{items.map((x) => <li key={x} dir="auto">{x}</li>)}</ul></div> : null);
const due = (s: Notes['steps'][number]) => `${s.title}${s.due ? ` (by ${new Date(`${s.due}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })})` : ''}`;

export function MeetingNotes({ m, open, edit }: { m: WithNotes; open?: boolean; edit: boolean }) {
  const [text, setText] = useState<string | null>(null), [busy, start] = useTransition(), toast = useToast(), n = m.ai_notes;
  if (m.unfinished && !m.heard) return edit ? <p className="flex flex-wrap items-center gap-3 text-xs text-white/60">The recording of this meeting was not finished. <ActionButton run={() => finishRecordingAction(m.id)}>Write the notes</ActionButton></p> : null;
  if (!n && !m.heard && !m.recording_url) return null;
  return (
    <details open={open} className="group text-sm">
      <summary className="cursor-pointer text-xs text-brand-400 hover:text-white">Notes of this meeting</summary>
      <div className="mt-3 max-w-3xl space-y-4 pb-2">
        {n && <p dir="auto" className="whitespace-pre-line leading-relaxed text-white/85">{n.summary}</p>}
        {n && <div className="grid gap-4 sm:grid-cols-2"><List title="Decided" items={n.decisions} /><List title="What they want" items={n.wants} /><List title="You do next" items={n.steps.filter((s) => s.who === 'me').map(due)} /><List title="They do next" items={n.steps.filter((s) => s.who === 'them').map(due)} />{n.money && <List title="Money" items={[n.money]} />}</div>}
        <div className="flex flex-wrap items-center gap-2">
          {m.heard && text === null && <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => start(async () => { const r = await transcriptAction(m.id); if (r.ok) setText(r.data ?? ''); else toast(r.error, false); })}>Read everything that was said</button>}
          {m.recording_url && <a href={m.recording_url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">Open the recording</a>}
          {m.heard && edit && <ActionButton run={() => writeNotesAction(m.id)}>{n ? 'Write the notes again' : 'Write the notes'}</ActionButton>}
        </div>
        {text !== null && <div className="max-h-96 space-y-1.5 overflow-y-auto rounded-lg border border-line p-4 text-[13px] leading-relaxed text-white/80">{text.split('\n').map((l, i) => <p key={i} dir="auto">{l}</p>)}</div>}
      </div>
    </details>
  );
}
/** The notes as a full line under their meeting in a table. */
export const NotesRow = ({ m, cols, open, edit }: { m: WithNotes; cols: number; open?: boolean; edit: boolean }) => (m.ai_notes || m.heard || m.recording_url || m.unfinished ? <tr id={`m-${m.id}`} className="!border-t-0"><td className="td pt-0" colSpan={cols}><MeetingNotes m={m} open={open} edit={edit} /></td></tr> : null);
