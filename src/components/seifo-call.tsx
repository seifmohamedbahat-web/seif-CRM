'use client';
import { useEffect, useRef, useState } from 'react';
import { Phone, PhoneOff } from 'lucide-react';
import { cairoClock, isRing, markRang, rangOn, ringDue, type RingKind, type Rings } from '@/lib/ring-clock';
import { LogoMark } from './logo';

const WHAT: Record<RingKind, string> = { daily: 'Your numbers for today', weekly: 'The report of this week', monthly: 'The report of the month' };



/** Two soft tones every three seconds, until it is answered. Browsers stay silent until the page was clicked once; the screen still shows. */
function ring() {
  let ctx: AudioContext | null = null;
  try { ctx = new AudioContext(); } catch { return () => {}; }
  const beep = () => { for (const [f, at] of [[660, 0], [880, 0.28]] as const) { const o = ctx!.createOscillator(), g = ctx!.createGain(), t = ctx!.currentTime + at; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24); o.connect(g).connect(ctx!.destination); o.start(t); o.stop(t + 0.26); } navigator.vibrate?.([300, 150, 300]); };
  beep();
  const timer = setInterval(beep, 3000);
  return () => { clearInterval(timer); navigator.vibrate?.(0); void ctx!.close(); };
}

/** Seifo calls you inside the CRM, for free: every day, every Thursday and on day 1. It also rings from a notification (?call=weekly) and from "Ring here now". */
export function SeifoCall({ rings, onAnswer }: { rings: Rings | null; onAnswer: (k: RingKind) => void }) {
  const [on, setOn] = useState<RingKind | null>(null);
  const answer = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const now = () => setOn('daily');
    window.addEventListener('seifo:call', now);
    const u = new URL(location.href), k = u.searchParams.get('call');
    if (isRing(k)) { u.searchParams.delete('call'); history.replaceState(null, '', u); markRang(k); setOn(k); } // answered from the notification, so not again today
    return () => window.removeEventListener('seifo:call', now);
  }, []);
  const plan = JSON.stringify(rings);
  useEffect(() => {
    const r = JSON.parse(plan) as Rings | null; if (!r) return;
    const look = () => { const k = ringDue(r, cairoClock(), rangOn); if (k) { markRang(k); setOn(k); } };
    look();
    const t = setInterval(look, 20_000);
    return () => clearInterval(t);
  }, [plan]);
  useEffect(() => {
    if (!on) return;
    answer.current?.focus();
    const stop = ring(), end = setTimeout(() => setOn(null), 60_000);
    return () => { stop(); clearTimeout(end); };
  }, [on]);
  if (!on) return null;
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="seifo-call" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOn(null); } }} className="fixed inset-0 z-[70] flex flex-col items-center justify-between bg-surface px-6 py-20">
      <div className="flex flex-col items-center gap-5 text-center">
        <LogoMark size={112} />
        <h2 id="seifo-call" className="text-2xl font-semibold">Seifo is calling</h2>
        <p className="text-sm text-white/60">{WHAT[on]}</p>
      </div>
      <div className="flex gap-16">
        <button onClick={() => setOn(null)} className="flex flex-col items-center gap-2 text-xs text-white/70"><span className="grid h-16 w-16 place-items-center rounded-full bg-red-600 text-white"><PhoneOff className="h-6 w-6" /></span>Not now</button>
        <button ref={answer} onClick={() => { const k = on; setOn(null); onAnswer(k); }} className="flex flex-col items-center gap-2 text-xs text-white/70"><span className="grid h-16 w-16 place-items-center rounded-full bg-emerald-600 text-white"><Phone className="h-6 w-6" /></span>Answer</button>
      </div>
    </div>
  );
}
