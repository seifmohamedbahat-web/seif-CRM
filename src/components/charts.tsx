'use client';
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import Link from 'next/link';
import { SERIES } from '@/lib/palette';
import { cn } from '@/lib/util';

export type Point = { key: string; label: string; values: Record<string, number | undefined> };
export type Series = { key: string; name: string; color?: string };
type Format = 'number' | 'egp' | 'percent';
const show = (n: number, f: Format = 'number') => n.toLocaleString('en-US', { maximumFractionDigits: f === 'egp' ? 0 : 1 }) + (f === 'egp' ? ' EGP' : f === 'percent' ? '%' : '');
const short = (n: number) => (Math.abs(n) < 10_000 ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 }));
/** Round numbers for the axis: 0, 2, 4, 6. */
function ticks(max: number) {
  const raw = Math.max(max, 1) / 3, p = 10 ** Math.floor(Math.log10(raw)), step = Math.max(1, [1, 2, 5, 10].map((x) => x * p).find((x) => x >= raw)!);
  return Array.from({ length: Math.ceil(Math.max(max, 1) / step) + 1 }, (_, i) => i * step);
}
/** The point under the mouse or finger, also with the arrow keys. */
function usePick(n: number) {
  const [i, set] = useState<number | null>(null);
  const at = (e: PointerEvent<HTMLElement>) => { const r = e.currentTarget.getBoundingClientRect(); set(Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n)))); };
  const key = (e: KeyboardEvent) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); set((x) => Math.min(n - 1, Math.max(0, (x ?? (d > 0 ? -1 : n)) + d))); } else if (e.key === 'Escape') set(null); };
  return { i, box: { tabIndex: 0, onPointerMove: at, onPointerDown: at, onPointerLeave: () => set(null), onBlur: () => set(null), onKeyDown: key } };
}
const color = (s: Series, i: number) => s.color ?? SERIES[i % SERIES.length];

const Legend = ({ series, line }: { series: Series[]; line?: boolean }) => series.length < 2 ? null : (
  <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/70">{series.map((s, i) => <li key={s.key} className="inline-flex items-center gap-2"><span className={line ? 'h-0.5 w-4 rounded' : 'h-2.5 w-2.5 rounded-[3px]'} style={{ background: color(s, i) }} />{s.name}</li>)}</ul>
);
function Tip({ at, n, title, rows, total }: { at: number; n: number; title: string; rows: { name: string; color?: string; text: string }[]; total?: string }) {
  const x = ((at + 0.5) / n) * 100;
  return (
    <div className="pointer-events-none absolute top-0 z-10 min-w-28 rounded-lg border border-white/10 bg-[#111] px-3 py-2 text-xs shadow-xl" style={x < 30 ? { left: `${x}%` } : x > 70 ? { right: `${100 - x}%` } : { left: `${x}%`, transform: 'translateX(-50%)' }}>
      <div className="mb-1 whitespace-nowrap text-white/60">{title}</div>
      {rows.map((r) => <div key={r.name} className="flex items-center gap-2 whitespace-nowrap">{r.color && <span className="h-0.5 w-3 rounded" style={{ background: r.color }} />}<b className="font-semibold tabular-nums">{r.text}</b><span className="text-white/60">{r.name}</span></div>)}
      {total && <div className="mt-1 border-t border-white/10 pt-1 font-semibold tabular-nums">{total}</div>}
    </div>
  );
}
/** The same numbers as text, for screen readers and for copying. */
const Numbers = ({ points, series, format }: { points: Point[]; series: Series[]; format?: Format }) => (
  <details className="mt-3 text-xs text-white/60">
    <summary className="cursor-pointer select-none hover:text-white">Numbers</summary>
    <div className="mt-2 max-h-56 overflow-auto"><table className="w-full"><thead><tr><th className="py-1 pr-3 text-left font-medium">Date</th>{series.map((s) => <th key={s.key} className="py-1 pl-3 text-right font-medium">{s.name}</th>)}</tr></thead>
      <tbody>{points.map((p) => <tr key={p.key} className="border-t border-white/[0.05]"><td className="whitespace-nowrap py-1 pr-3">{p.label}</td>{series.map((s) => <td key={s.key} className="py-1 pl-3 text-right tabular-nums text-white/80">{show(p.values[s.key] ?? 0, format)}</td>)}</tr>)}</tbody></table></div>
  </details>
);
const Axis = ({ list, top }: { list: number[]; top: number }) => <>{list.map((t) => <div key={t} className="absolute inset-x-0 border-t border-white/[0.07]" style={{ bottom: `${(t / top) * 100}%` }}><span className="absolute -left-2 -translate-x-full -translate-y-1/2 text-[11px] tabular-nums text-white/45">{short(t)}</span></div>)}</>;
/** A few dates under the chart. Phones show every other one. */
function Dates({ labels }: { labels: string[] }) {
  const n = labels.length, step = Math.max(1, Math.ceil(n / 6)), shown = labels.map((l, i) => ({ l, i })).filter(({ i }) => i % step === 0 && (i === 0 || n - i > step / 2));
  return <div className="relative mt-2 h-4 text-[11px] text-white/45">{shown.map(({ l, i }, k) => <span key={i} className={cn('absolute -translate-x-1/2 whitespace-nowrap', k % 2 && 'hidden sm:inline')} style={{ left: `${((i + 0.5) / n) * 100}%` }}>{l}</span>)}</div>;
}

/** Amounts over time. More than one series is stacked. */
export function Columns({ points, series, label, format = 'number', height = 160 }: { points: Point[]; series: Series[]; label: string; format?: Format; height?: number }) {
  const { i, box } = usePick(points.length);
  const sum = (p: Point) => series.reduce((n, s) => n + (p.values[s.key] ?? 0), 0);
  const list = ticks(Math.max(0, ...points.map(sum))), top = list.at(-1)!;
  if (!points.length) return <p className="py-10 text-center text-xs text-white/60">Nothing in these dates yet</p>;
  return (
    <figure aria-label={label}>
      <Legend series={series} />
      <div className="pl-11">
        <div className="relative cursor-crosshair touch-pan-y rounded-sm outline-offset-4" style={{ height }} {...box}>
          <Axis list={list} top={top} />
          <div className="absolute inset-0 flex">{points.map((p, k) => (
            <div key={p.key} className="flex min-w-0 flex-1 items-end justify-center px-px">
              <div className={cn('flex w-full max-w-6 flex-col-reverse gap-[2px] overflow-hidden rounded-t transition-opacity', i !== null && i !== k && 'opacity-50')} style={{ height: `${(sum(p) / top) * 100}%`, minHeight: sum(p) ? 3 : 0 }}>
                {series.map((s, j) => (p.values[s.key] ? <div key={s.key} className="min-h-px w-full" style={{ background: color(s, j), flexGrow: p.values[s.key], flexBasis: 0 }} /> : null))}
              </div>
            </div>
          ))}</div>
          {i !== null && points[i] && <Tip at={i} n={points.length} title={points[i].label} rows={series.filter((s) => series.length === 1 || points[i].values[s.key]).map((s) => ({ name: s.name, color: series.length > 1 ? color(s, series.indexOf(s)) : undefined, text: show(points[i].values[s.key] ?? 0, format) }))} total={series.length > 1 ? show(sum(points[i]), format) : undefined} />}
        </div>
        <Dates labels={points.map((p) => p.label)} />
      </div>
      <Numbers points={points} series={series} format={format} />
    </figure>
  );
}

/** How a level moves over time, for example followers. The axis starts near the lowest value. */
export function Lines({ points, series, label }: { points: Point[]; series: Series[]; label: string }) {
  const { i, box } = usePick(points.length);
  const all = points.flatMap((p) => series.flatMap((s) => p.values[s.key] ?? [])), hi = Math.max(...all), lo = Math.min(...all), pad = Math.max(1, (hi - lo) * 0.1), min = Math.max(0, Math.floor(lo - pad)), max = Math.ceil(hi + pad);
  const X = (k: number) => ((k + 0.5) / points.length) * 100, Y = (v: number) => 100 - ((v - min) / (max - min)) * 100;
  return (
    <figure aria-label={label}>
      <Legend series={series} line />
      <div className="pl-11">
        <div className="relative h-40 cursor-crosshair touch-pan-y outline-offset-4" {...box}>
          {[min, Math.round((min + max) / 2), max].map((t) => <div key={t} className="absolute inset-x-0 border-t border-white/[0.07]" style={{ top: `${Y(t)}%` }}><span className="absolute -left-2 -translate-x-full -translate-y-1/2 text-[11px] tabular-nums text-white/45">{short(t)}</span></div>)}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
            {series.map((s, j) => <polyline key={s.key} fill="none" stroke={color(s, j)} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" points={points.flatMap((p, k) => (p.values[s.key] === undefined ? [] : [`${X(k)},${Y(p.values[s.key]!)}`])).join(' ')} />)}
          </svg>
          {i !== null && <div className="absolute inset-y-0 w-px bg-white/25" style={{ left: `${X(i)}%` }} />}
          {series.map((s, j) => points.map((p, k) => (p.values[s.key] !== undefined && (k === i || points.length === 1) ? <span key={`${s.key}${k}`} className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[#0b0b0c]" style={{ left: `${X(k)}%`, top: `${Y(p.values[s.key]!)}%`, background: color(s, j) }} /> : null)))}
          {i !== null && <Tip at={i} n={points.length} title={points[i].label} rows={series.filter((s) => points[i].values[s.key] !== undefined).map((s) => ({ name: s.name, color: color(s, series.indexOf(s)), text: show(points[i].values[s.key]!) }))} />}
        </div>
        <Dates labels={points.map((p) => p.label)} />
      </div>
      <Numbers points={points} series={series} />
    </figure>
  );
}

/** Things compared with each other: one bar each, the number at its end. */
export function Rows({ rows, format = 'number', max, empty = 'Nothing in these dates yet' }: { rows: { name: string; value: number; href?: string; note?: string }[]; format?: Format; /** What a full bar means. */ max?: number; empty?: string }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="py-6 text-center text-xs text-white/60">{empty}</p>;
  return (
    <ul className="space-y-3">{rows.map((r) => (
      <li key={r.name} title={r.note} className="text-xs">
        <div className="mb-1.5 flex items-baseline justify-between gap-3"><span dir="auto" className="min-w-0 truncate text-white/75">{r.href ? <Link href={r.href} className="hover:text-blue-300">{r.name}</Link> : r.name}</span><span className="shrink-0 font-semibold tabular-nums">{show(r.value, format)}</span></div>
        <div className="h-2 rounded-r bg-white/[0.05]"><div className="h-full rounded-r" style={{ background: SERIES[0], width: `${Math.max(r.value > 0 ? 1 : 0, (Math.max(r.value, 0) / top) * 100)}%` }} /></div>
      </li>
    ))}</ul>
  );
}

/** How one amount splits, above a list that names the parts. */
export function Split({ parts, label }: { parts: { name: string; value: number; color: string }[]; label: string }) {
  const on = parts.filter((p) => p.value > 0), all = on.reduce((n, p) => n + p.value, 0);
  return <div role="img" aria-label={`${label}: ${on.map((p) => `${p.name} ${Math.round((p.value / all) * 100)}%`).join(', ') || 'nothing yet'}`} className="flex h-2 gap-[2px] overflow-hidden rounded-full bg-white/[0.05]">{on.map((p) => <div key={p.name} title={`${p.name}: ${Math.round((p.value / all) * 100)}%`} className="min-w-1" style={{ background: p.color, flexGrow: p.value, flexBasis: 0 }} />)}</div>;
}

/** Each step with how many got there, and which share that is: of the step before, or of the first one. */
export function Funnel({ stages, of = 'before' }: { stages: { label: string; value: number }[]; of?: 'before' | 'first' }) {
  const max = Math.max(1, ...stages.map((s) => s.value));
  return (
    <ol className="space-y-2.5">
      {stages.map((s, i) => {
        const base = of === 'first' ? stages[0] : stages[i - 1], before = i ? base.value : 0;
        return (
          <li key={s.label} className="grid grid-cols-[92px_1fr_auto] items-center gap-3 text-xs sm:grid-cols-[110px_1fr_auto]">
            <span className="text-white/70">{s.label}</span>
            <span className="h-3 rounded-r bg-white/[0.05]"><span className="block h-full rounded-r" style={{ background: SERIES[0], width: `${Math.max(s.value ? 2 : 0, (s.value / max) * 100)}%` }} /></span>
            <span className="min-w-[76px] text-right tabular-nums"><span className="font-semibold text-white">{s.value.toLocaleString('en-US')}</span><span className="ml-1.5 inline-block w-9 text-white/60" title={i ? `Of ${base.label.toLowerCase()}` : undefined}>{before ? `${Math.round((s.value / before) * 100)}%` : ''}</span></span>
          </li>
        );
      })}
    </ol>
  );
}
