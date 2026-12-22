'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Search } from 'lucide-react';
import { cn } from '@/lib/util';

type Choice = { value: string; n: number };
type Now = { q?: string; country?: string; industry?: string; sort?: string };
const names = typeof Intl !== 'undefined' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
const nameOf = (c: string) => { try { return /^[A-Z]{2}$/.test(c) ? names?.of(c) ?? c : c; } catch { return c; } };
const word = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Search and filters of the leads. A choice works at once, there is nothing to apply. */
export function LeadFilters({ now, countries, industries }: { now: Now; countries: Choice[]; industries: Choice[] }) {
  const router = useRouter(), path = usePathname(), params = useSearchParams(), [busy, start] = useTransition(), [q, setQ] = useState(now.q ?? ''), typed = useRef(false);
  const set = (o: Now) => { const p = new URLSearchParams(params); p.delete('page'); for (const [k, v] of Object.entries(o)) if (v) p.set(k, v); else p.delete(k); start(() => router.replace(`${path}?${p}`, { scroll: false })); };
  useEffect(() => { if (!typed.current) return; const t = setTimeout(() => { typed.current = false; set({ q: q.trim() }); }, 350); return () => clearTimeout(t); }); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (k: 'country' | 'industry' | 'sort', label: string, options: [string, string][], first: string) => (
    <label className="block min-w-0"><span className="mb-1.5 block text-xs text-white/60">{label}</span>
      <select className={cn('field', now[k] && 'border-brand-500')} value={now[k] ?? ''} onChange={(e) => set({ [k]: e.target.value })}><option value="">{first}</option>{options.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
  );
  const on = now.q || now.country || now.industry || now.sort;
  return (
    <div className={cn('grid gap-3 border-b border-line p-4 transition-opacity sm:grid-cols-3 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))_auto]', busy && 'opacity-60')} aria-busy={busy}>
      <label className="block min-w-0 sm:col-span-3 lg:col-span-1"><span className="mb-1.5 block text-xs text-white/60">Search</span>
        <span className="relative block"><Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-400" /><input type="search" dir="auto" className="field !pl-9" value={q} placeholder="Name, industry, city, @instagram" onChange={(e) => { typed.current = true; setQ(e.target.value); }} /></span></label>
      {pick('country', 'Country', countries.map((c) => [c.value, `${nameOf(c.value)} (${c.n})`]), 'All countries')}
      {pick('industry', 'Industry', industries.map((c) => [c.value, `${word(c.value)} (${c.n})`]), 'All industries')}
      {pick('sort', 'Order', [['new', 'Newest first'], ['name', 'Name, A to Z']], 'Best score first')}
      <button type="button" disabled={!on} onClick={() => { typed.current = false; setQ(''); set({ q: '', country: '', industry: '', sort: '' }); }} className="btn-ghost self-end">Clear</button>
    </div>
  );
}
