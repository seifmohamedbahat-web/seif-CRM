'use client';
import { useState } from 'react';
import { Mic, Phone } from 'lucide-react';
import { Tag, type Tone } from './ui';
import type { Call } from '@/lib/phone-calls';

const KIND: Record<string, string> = { daily: 'Daily report', weekly: 'Weekly report', monthly: 'Monthly report', now: 'Test call', talk: 'Talk in the CRM' };
const STATE: Record<string, [string, Tone]> = { placing: ['Ordering', 'gray'], placed: ['Ordered', 'blue'], answered: ['Answered', 'green'], missed: ['Not answered', 'amber'], refused: ['Did not work', 'red'], rung: ['Rang in the CRM', 'gray'] };
const length = (s: number | null) => (s ? (s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}` : `${s} s`) : null);

export function CallRow({ c }: { c: Call }) {
  const [open, setOpen] = useState(false), [label, tone] = STATE[c.state] ?? [c.state, 'gray' as Tone], Icon = c.kind === 'talk' ? Mic : Phone, has = c.recorded || c.transcript || c.summary || c.error;
  return (
    <li className="border-t border-line first:border-t-0">
      <button type="button" disabled={!has} onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 text-left hover:bg-tint disabled:hover:bg-transparent">
        <Icon aria-hidden className="h-4 w-4 shrink-0 text-brand-500" />
        <span className="w-44 shrink-0 text-sm font-medium">{KIND[c.kind] ?? c.kind}</span>
        <span className="min-w-0 flex-1 text-xs text-white/65">{new Date(c.at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{length(c.seconds) && `, ${length(c.seconds)}`}</span>
        {c.price ? <span className="text-xs tabular-nums text-white/70">${c.price.toFixed(2)}</span> : null}
        {c.recorded && <span className="text-xs text-brand-400">Recording</span>}
        <Tag tone={tone}>{label}</Tag>
        {has && <span className="text-xs text-white/50">{open ? 'Close' : 'Open'}</span>}
      </button>
      {open && (
        <div className="space-y-3 px-5 pb-5 pl-[3.25rem]">
          {c.recorded && <audio controls preload="none" src={`/api/calls/${c.id}/recording`} className="w-full max-w-xl" />}
          {c.summary && <div><h4 className="text-xs font-medium text-white/60">Summary</h4><p dir="auto" className="mt-1 text-sm leading-relaxed text-white/85">{c.summary}</p></div>}
          {c.transcript && <div><h4 className="text-xs font-medium text-white/60">What was said</h4><p dir="auto" className="mt-1 max-h-72 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-white/75">{c.transcript}</p></div>}
          {c.error && c.state !== 'answered' && <p className="text-xs text-red-300">{c.error}</p>}
        </div>
      )}
    </li>
  );
}
