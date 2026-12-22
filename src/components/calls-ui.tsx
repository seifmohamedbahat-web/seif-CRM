'use client';
import { useState } from 'react';
import { Phone, PhoneCall } from 'lucide-react';
import { ActionButton } from './action';
import { Field } from './ui';
import { callNowAction, saveSettingsAction } from '@/actions/admin';
import type { Settings } from '@/lib/settings';

const ROWS = [['daily', 'Every day', 'Yesterday in numbers and what is on today'], ['weekly', 'Every Thursday', 'The report of the week and the plan for the next one'], ['monthly', 'Day 1 of the month', 'The report of the month before']] as const;
const STATE: Record<string, [string, string]> = { placing: ['Ordering', 'text-white/60'], placed: ['Ordered', 'text-brand-400'], answered: ['Answered', 'text-emerald-400'], missed: ['Not answered', 'text-amber-200'], refused: ['Did not work', 'text-red-300'], rung: ['Rang in the CRM', 'text-white/70'] };
type Last = { id: string; kind: string; state: string; at: string; price: number | null; error: string | null }[];

export function CallsForm({ value, brandPhone, bland, spent, last }: { value: Settings['calls']; brandPhone: string; bland: boolean; spent: number; last: Last }) {
  const [c, setC] = useState(value);
  return (
    <div className="space-y-5 p-5">
      <div className="space-y-2">
        {ROWS.map(([k, name, what]) => (
          <div key={k} className="flex flex-wrap items-center gap-3 rounded-xl border border-line px-3.5 py-3">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-blue-600" checked={c[k].on} onChange={(e) => setC({ ...c, [k]: { ...c[k], on: e.target.checked } })} /><span className="min-w-0"><b className="font-medium">{name}</b><span className="block text-xs text-muted">{what}</span></span></label>
            <input type="time" aria-label={`${name}, time in Cairo`} className="field w-32" value={c[k].at} disabled={!c[k].on} onChange={(e) => e.target.value && setC({ ...c, [k]: { ...c[k], at: e.target.value } })} />
          </div>
        ))}
      </div>
      {bland ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex cursor-pointer items-center gap-3 text-sm sm:col-span-3"><input type="checkbox" className="h-4 w-4 accent-blue-600" checked={c.phone} onChange={(e) => setC({ ...c, phone: e.target.checked })} />Call my phone with Bland. Off: it only rings in the CRM and as a notification, for free</label>
          <Field label="Your number" hint={`Empty: ${brandPhone}`}><input className="field" dir="ltr" inputMode="tel" placeholder={brandPhone} value={c.number} onChange={(e) => setC({ ...c, number: e.target.value.replace(/[^\d+]/g, '') })} /></Field>
          <Field label="Longest call, minutes"><input className="field" type="number" min={1} max={10} value={c.maxMinutes} onChange={(e) => setC({ ...c, maxMinutes: Math.min(10, Math.max(1, Number(e.target.value) || 1)) })} /></Field>
          <Field label="Most in a month, dollars" hint={`This month so far: $${spent.toFixed(2)}`}><input className="field" type="number" min={1} max={200} value={c.monthlyCap} onChange={(e) => setC({ ...c, monthlyCap: Math.max(1, Number(e.target.value) || 1) })} /></Field>
        </div>
      ) : <p className="text-sm text-white/70">Now it rings inside the CRM and as a notification on every device that is turned on here. For a real phone call, connect Bland in Connectors.</p>}
      <div className="flex flex-wrap gap-2">
        <ActionButton className="btn-primary btn-sm" run={() => saveSettingsAction('calls', c)}>Save calls</ActionButton>
        {bland && <ActionButton className="btn-ghost btn-sm" run={() => callNowAction()}><PhoneCall className="h-3.5 w-3.5" />Call my phone now</ActionButton>}
        <button type="button" className="btn-ghost btn-sm" onClick={() => window.dispatchEvent(new Event('seifo:call'))}><Phone className="h-3.5 w-3.5" />Ring here now</button>
      </div>
      {last.length > 0 && <ul className="divide-y divide-line border-t border-line text-sm">{last.map((l) => { const [t, tone] = STATE[l.state] ?? [l.state, '']; return (
        <li key={l.id} className="flex flex-wrap items-center gap-x-3 py-2.5"><span className="w-20 text-white/70">{l.kind === 'now' ? 'Test' : l.kind[0].toUpperCase() + l.kind.slice(1)}</span><span className="flex-1 text-xs text-muted">{new Date(l.at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>{l.price ? <span className="text-xs tabular-nums text-white/70">${l.price.toFixed(2)}</span> : null}<span className={`text-xs ${tone}`}>{t}</span>{l.error && l.state !== 'answered' && <span className="w-full text-xs text-white/55">{l.error}</span>}</li>); })}</ul>}
    </div>
  );
}
