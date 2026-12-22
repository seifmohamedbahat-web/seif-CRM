'use client';
import { useEffect, useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarDays } from 'lucide-react';
import { RANGES, type RangeKey } from '@/lib/range';
import { cn } from '@/lib/util';

const PAST: (RangeKey | `${number}`)[] = ['today', 'yesterday', '7', '14', '30', '90', '365', 'month', 'last-month', 'year', 'last-year', 'all'];
const COMING: RangeKey[] = ['tomorrow', 'next7', 'next30'];

/** The dates of the page. They are in its address, so a link or a refresh keeps them. */
export function RangePicker({ range, ahead }: { range: { key: string; from: string | null; to: string | null }; /** Also days that are still to come. */ ahead?: boolean }) {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  const [busy, start] = useTransition();
  const [key, setKey] = useState(range.key);
  const [from, setFrom] = useState(range.from ?? ''), [to, setTo] = useState(range.to ?? '');
  useEffect(() => { setKey(range.key); setFrom(range.from ?? ''); setTo(range.to ?? ''); }, [range.key, range.from, range.to]);
  const go = (q: Record<string, string>) => {
    const p = new URLSearchParams(params);
    for (const k of ['range', 'from', 'to']) p.delete(k);
    for (const [k, v] of Object.entries(q)) p.set(k, v);
    start(() => router.push(`${path}?${p}`, { scroll: false }));
  };
  const options = (keys: (RangeKey | `${number}`)[]) => keys.map((k) => <option key={k} value={k}>{RANGES[k as RangeKey]}</option>);
  return (
    <form className={cn('flex flex-wrap items-center gap-2 transition-opacity', busy && 'opacity-60')} aria-busy={busy} onSubmit={(e) => { e.preventDefault(); if (from && to) go({ from, to }); }}>
      <div className="relative">
        <CalendarDays aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-400" />
        <select aria-label="Dates" className="field !w-auto min-w-[190px] !pl-9" value={key} onChange={(e) => { setKey(e.target.value); if (e.target.value !== 'custom') go({ range: e.target.value }); }}>
          {ahead ? <><optgroup label="Up to now">{options(PAST)}</optgroup><optgroup label="Coming">{options(COMING)}</optgroup></> : options(PAST)}
          <option value="custom">Choose dates…</option>
        </select>
      </div>
      {key === 'custom' ? (
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="From" type="date" className="field !w-auto" value={from} max={ahead ? undefined : to || undefined} onChange={(e) => setFrom(e.target.value)} required />
          <span className="text-xs text-white/60">to</span>
          <input aria-label="To" type="date" className="field !w-auto" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} required />
          <button className="btn-primary">Show</button>
        </div>
      ) : <button type="button" className="btn-ghost" onClick={() => setKey('custom')}>Choose dates</button>}
    </form>
  );
}
