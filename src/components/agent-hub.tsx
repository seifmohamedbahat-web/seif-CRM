'use client';
import { useEffect, useState } from 'react';
import { AtSign, Mail, Play, RefreshCw } from 'lucide-react';
import { ActionButton } from './action';
import { Field } from './ui';
import { useToast } from './toast';
import { runResearchAction, runStageAction, syncRunAction } from '@/actions/crm';
import { saveSettingsAction } from '@/actions/admin';
import type { Settings } from '@/lib/settings';
import { useRouter } from 'next/navigation';

export function ResearchForm({ presets }: { presets: Settings['research']['presets'] }) {
  const [mode, setMode] = useState<'email' | 'instagram'>('email');
  const [query, setQuery] = useState('dental clinic');
  const [location, setLocation] = useState('Alexandria, Egypt');
  const [max, setMax] = useState(20);
  return (
    <div className="space-y-4 p-5">
      <div className="grid grid-cols-2 gap-2">
        {([['email', 'Email leads', Mail, 'Google Maps businesses with no website'], ['instagram', 'Instagram leads', AtSign, 'Instagram business accounts with no real site']] as const).map(([k, label, Icon, sub]) => (
          <button key={k} onClick={() => setMode(k)} className={`rounded-xl border p-3.5 text-left transition ${mode === k ? 'border-blue-500/60 bg-blue-500/10' : 'border-white/10 bg-white/[0.02] hover:border-white/20'}`}>
            <Icon className={`mb-2 h-4 w-4 ${mode === k ? 'text-blue-300' : 'text-white/40'}`} /><div className="text-sm font-bold">{label}</div><div className="mt-0.5 text-[11px] text-white/40">{sub}</div>
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-[1.2fr_1.2fr_90px]">
        <Field label="Search for"><input className="field" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="dental clinic" /></Field>
        <Field label="Where"><input className="field" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Alexandria, Egypt" /></Field>
        <Field label="Max"><input className="field" type="number" min={1} max={100} value={max} onChange={(e) => setMax(Number(e.target.value))} /></Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ActionButton className="btn-primary" run={() => runResearchAction(mode, query, location, max)}><Play className="h-4 w-4" />Start research</ActionButton>
        {presets.slice(0, 3).map((p, i) => <button key={i} className="rounded-full border border-white/10 px-3 py-1.5 text-[11px] text-white/50 hover:text-white" onClick={() => { setMode(p.mode); setQuery(p.query); setLocation(p.location); setMax(p.max); }}>{p.mode === 'email' ? '✉' : '@'} {p.query} · {p.location.split(',')[0]}</button>)}
      </div>
    </div>
  );
}

export function RunPoller({ active }: { active: boolean }) {
  const router = useRouter();
  const toast = useToast();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(async () => { const r = await syncRunAction(); if (r.ok) router.refresh(); else toast(r.error, false); }, 15000);
    return () => clearInterval(t);
  }, [active, router, toast]);
  return active ? <span className="inline-flex items-center gap-2 font-mono text-[11px] text-cyan-300"><RefreshCw className="h-3 w-3 animate-spin" />checking Apify every 15s</span> : null;
}

export function StageButtons() {
  return (
    <div className="flex flex-wrap gap-2 p-5">
      <ActionButton className="btn-ghost btn-sm" run={() => runStageAction('research')} title="Start the saved daily searches">1 · Start searches</ActionButton>
      <ActionButton className="btn-ghost btn-sm" run={() => runStageAction('process')} title="Ingest finished runs, build demos, draft outreach">2 · Ingest, demo & draft</ActionButton>
      <ActionButton className="btn-ghost btn-sm" confirm="Send approved emails now?" run={() => runStageAction('send')} title="Send approved emails within the cap">3 · Send approved</ActionButton>
      <ActionButton className="btn-ghost btn-sm" run={() => runStageAction('brief')}>Daily brief</ActionButton>
      <ActionButton className="btn-primary btn-sm" confirm="Run the whole daily pipeline now?" run={() => runStageAction('all')}>Run everything</ActionButton>
    </div>
  );
}

export function AutomationForm({ initial }: { initial: Settings['research'] }) {
  const [enabled, setEnabled] = useState(initial.dailyEnabled);
  const [presets, setPresets] = useState(initial.presets);
  const set = (i: number, patch: Partial<Settings['research']['presets'][number]>) => setPresets((p) => p.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-4 p-5">
      <label className="flex cursor-pointer items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-blue-600" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /><span><b>Run these searches every day</b> <span className="text-muted">(via cron — see README for the schedule)</span></span></label>
      {presets.map((p, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[110px_1fr_1fr_80px_auto]">
          <select className="field" value={p.mode} onChange={(e) => set(i, { mode: e.target.value as 'email' | 'instagram' })}><option value="email">Email</option><option value="instagram">Instagram</option></select>
          <input className="field" value={p.query} onChange={(e) => set(i, { query: e.target.value })} placeholder="query" />
          <input className="field" value={p.location} onChange={(e) => set(i, { location: e.target.value })} placeholder="location" />
          <input className="field" type="number" min={1} max={100} value={p.max} onChange={(e) => set(i, { max: Number(e.target.value) })} />
          <button className="btn-danger btn-sm" onClick={() => setPresets((x) => x.filter((_, j) => j !== i))} aria-label="Remove">✕</button>
        </div>
      ))}
      <div className="flex gap-2">
        <button className="btn-ghost btn-sm" onClick={() => setPresets((x) => [...x, { mode: 'email', query: '', location: 'Alexandria, Egypt', max: 20 }])}>+ Add search</button>
        <ActionButton className="btn-primary btn-sm" run={() => saveSettingsAction('research', { dailyEnabled: enabled, presets: presets.filter((p) => p.query.trim()) })}>Save automation</ActionButton>
      </div>
    </div>
  );
}
