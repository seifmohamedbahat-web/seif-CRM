'use client';
import { useState } from 'react';

// Palette validated for dark surfaces from the reference set (blue / orange / aqua); text uses text tokens, never series colour.
export const SERIES = ['#3987e5', '#d95926', '#199e70'];

export function Funnel({ stages }: { stages: { label: string; value: number }[] }) {
  const max = Math.max(1, ...stages.map((s) => s.value));
  return (
    <ol className="space-y-2.5" aria-label="Sales funnel">
      {stages.map((s, i) => {
        const prev = i ? stages[i - 1].value : 0;
        const conv = i && prev ? Math.round((s.value / prev) * 100) : null;
        return (
          <li key={s.label} className="grid grid-cols-[92px_1fr_auto] items-center gap-3 text-xs sm:grid-cols-[110px_1fr_auto]">
            <span className="font-medium text-white/60">{s.label}</span>
            <span className="h-3.5 rounded-md bg-white/[0.04]" title={`${s.label}: ${s.value}`}>
              <span className="block h-full rounded-md bg-[#3987e5]" style={{ width: `${Math.max(s.value ? 2 : 0, (s.value / max) * 100)}%` }} />
            </span>
            <span className="min-w-[68px] text-right font-mono tabular-nums"><span className="font-semibold text-white">{s.value}</span>{conv !== null && <span className="ml-1.5 text-white/60">{conv}%</span>}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function Bars({ data, unit = '' }: { data: { label: string; value: number }[]; unit?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 560, H = 150, pad = 22;
  const max = Math.max(1, ...data.map((d) => d.value));
  const bw = (W - pad * 2) / data.length;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H + 22}`} className="w-full" role="img" aria-label="Chart: new leads per day">
        {[0, 0.5, 1].map((t) => <line key={t} x1={pad} x2={W - pad} y1={H - t * (H - 10)} y2={H - t * (H - 10)} stroke="rgba(255,255,255,.07)" strokeWidth="1" />)}
        {data.map((d, i) => {
          const h = (d.value / max) * (H - 10);
          const x = pad + i * bw + bw * 0.18;
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={pad + i * bw} y={0} width={bw} height={H + 20} fill="transparent" />
              <rect x={x} y={H - h} width={bw * 0.64} height={Math.max(h, d.value ? 2 : 0)} rx="4" fill={SERIES[0]} opacity={hover === null || hover === i ? 1 : 0.45} />
              {(i % Math.ceil(data.length / 7) === 0 || i === data.length - 1) && <text x={x + bw * 0.32} y={H + 16} textAnchor="middle" fontSize="10" fill="rgba(255,255,255,.4)">{d.label}</text>}
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-lg border border-white/10 bg-[#111] px-2.5 py-1.5 text-xs shadow-xl" style={{ left: `${((pad + hover * bw + bw / 2) / W) * 100}%` }}>
          <div className="text-white/60">{data[hover].label}</div>
          <div className="font-semibold tabular-nums">{data[hover].value}{unit}</div>
        </div>
      )}
    </div>
  );
}

export type LineSeries = { name: string; points: { x: string; y: number }[] };
export function Lines({ series }: { series: LineSeries[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const xs = Array.from(new Set(series.flatMap((s) => s.points.map((p) => p.x)))).sort();
  const W = 560, H = 160, padL = 40, padR = 14;
  const all = series.flatMap((s) => s.points.map((p) => p.y));
  const lo = Math.min(...all), hi = Math.max(...all);
  const min = lo === hi ? lo - 1 : lo, max = hi;
  const X = (i: number) => padL + (xs.length === 1 ? (W - padL - padR) / 2 : (i / (xs.length - 1)) * (W - padL - padR));
  const Y = (v: number) => H - 8 - ((v - min) / (max - min || 1)) * (H - 24);
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-white/70" aria-label="Legend">
        {series.map((s, i) => <span key={s.name} className="inline-flex items-center gap-2"><span className="h-0.5 w-4 rounded" style={{ background: SERIES[i % 3] }} />{s.name}</span>)}
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H + 22}`} className="w-full" role="img" aria-label="Followers over time" onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const x = ((e.clientX - r.left) / r.width) * W; let best = 0; xs.forEach((_, i) => { if (Math.abs(X(i) - x) < Math.abs(X(best) - x)) best = i; }); setHover(best); }}>
          {[0, 0.5, 1].map((t) => { const v = min + t * (max - min); return <g key={t}><line x1={padL} x2={W - padR} y1={Y(v)} y2={Y(v)} stroke="rgba(255,255,255,.07)" /><text x={padL - 6} y={Y(v) + 3} textAnchor="end" fontSize="10" fill="rgba(255,255,255,.4)">{Math.round(v).toLocaleString()}</text></g>; })}
          {series.map((s, si) => <polyline key={s.name} fill="none" stroke={SERIES[si % 3]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" points={s.points.map((p) => `${X(xs.indexOf(p.x))},${Y(p.y)}`).join(' ')} />)}
          {hover !== null && <line x1={X(hover)} x2={X(hover)} y1={4} y2={H - 4} stroke="rgba(255,255,255,.25)" strokeDasharray="3 3" />}
          {hover !== null && series.map((s, si) => { const p = s.points.find((q) => q.x === xs[hover]); return p ? <circle key={s.name} cx={X(hover)} cy={Y(p.y)} r="4" fill={SERIES[si % 3]} stroke="#0b0b0c" strokeWidth="2" /> : null; })}
          {[0, xs.length - 1].map((i) => xs[i] && <text key={i} x={X(i)} y={H + 16} textAnchor={i === 0 ? 'start' : 'end'} fontSize="10" fill="rgba(255,255,255,.4)">{xs[i].slice(5)}</text>)}
        </svg>
        {hover !== null && (
          <div className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-lg border border-white/10 bg-[#111] px-2.5 py-1.5 text-xs shadow-xl" style={{ left: `${(X(hover) / W) * 100}%` }}>
            <div className="text-white/60">{xs[hover]}</div>
            {series.map((s, si) => { const p = s.points.find((q) => q.x === xs[hover]); return p ? <div key={s.name} className="flex items-center gap-2 tabular-nums"><span className="h-2 w-2 rounded-full" style={{ background: SERIES[si % 3] }} />{s.name}: <b>{p.y.toLocaleString()}</b></div> : null; })}
          </div>
        )}
      </div>
    </div>
  );
}
