'use client';
import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { ActionButton } from './action';
import { useToast } from './toast';
import { runStageAction, syncRunAction } from '@/actions/crm';
import { saveSettingsAction } from '@/actions/admin';
import type { LeadMode, Settings } from '@/lib/settings';
import { useRouter } from 'next/navigation';

export function RunPoller({ active }: { active: boolean }) {
  const router = useRouter();
  const toast = useToast();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(async () => { const r = await syncRunAction(); if (r.ok) router.refresh(); else toast(r.error, false); }, 15000);
    return () => clearInterval(t);
  }, [active, router, toast]);
  return active ? <span className="inline-flex items-center gap-2 font-mono text-xs text-cyan-300"><RefreshCw className="h-3 w-3 animate-spin" />checking Apify every 15s</span> : null;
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
      <label className="flex cursor-pointer items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-blue-600" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /><span><b>Run these searches every day</b> <span className="text-muted">(via cron. See README for the schedule)</span></span></label>
      {presets.map((p, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[110px_1fr_1fr_80px_auto]">
          <select className="field" value={p.mode} onChange={(e) => set(i, { mode: e.target.value as LeadMode })}><option value="email">Email</option><option value="instagram">Instagram</option><option value="linkedin">LinkedIn</option></select>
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
