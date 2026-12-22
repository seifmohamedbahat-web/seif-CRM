'use client';
import { useEffect, useRef, useState } from 'react';
import { Phone, PhoneOff } from 'lucide-react';
import { LogoMark } from './logo';

const cairo = () => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()); const g = (t: string) => p.find((x) => x.type === t)?.value ?? ''; return { day: `${g('year')}-${g('month')}-${g('day')}`, min: Number(g('hour')) * 60 + Number(g('minute')) }; };

/** Two soft tones every three seconds, until it is answered. Browsers stay silent until the page was clicked once; the screen still shows. */
function ring() {
  let ctx: AudioContext | null = null;
  try { ctx = new AudioContext(); } catch { return () => {}; }
  const beep = () => { for (const [f, at] of [[660, 0], [880, 0.28]] as const) { const o = ctx!.createOscillator(), g = ctx!.createGain(), t = ctx!.currentTime + at; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24); o.connect(g).connect(ctx!.destination); o.start(t); o.stop(t + 0.26); } navigator.vibrate?.([300, 150, 300]); };
  beep();
  const timer = setInterval(beep, 3000);
  return () => { clearInterval(timer); navigator.vibrate?.(0); void ctx!.close(); };
}

/** Seifo calls you once a day inside the CRM, for free. It also rings from a notification (?call=1) and from "Call me now". */
export function SeifoCall({ at, onAnswer }: { at: string | null; onAnswer: () => void }) {
  const [on, setOn] = useState(false);
  const answer = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const now = () => setOn(true);
    window.addEventListener('seifo:call', now);
    const u = new URL(location.href);
    if (u.searchParams.get('call') === '1') {
      u.searchParams.delete('call'); history.replaceState(null, '', u);
      try { localStorage.setItem('seifo.called', cairo().day); } catch { /* storage may be blocked */ } // answered from the notification, so not again today
      now();
    }
    return () => window.removeEventListener('seifo:call', now);
  }, []);
  useEffect(() => {
    if (!at) return;
    const [h, m] = at.split(':').map(Number), due = h * 60 + m;
    const look = () => { try { const c = cairo(); if (c.min >= due && c.min < due + 120 && localStorage.getItem('seifo.called') !== c.day) { localStorage.setItem('seifo.called', c.day); setOn(true); } } catch { /* storage may be blocked */ } };
    look();
    const t = setInterval(look, 20_000);
    return () => clearInterval(t);
  }, [at]);
  useEffect(() => {
    if (!on) return;
    answer.current?.focus();
    const stop = ring(), end = setTimeout(() => setOn(false), 60_000);
    return () => { stop(); clearTimeout(end); };
  }, [on]);
  if (!on) return null;
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="seifo-call" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOn(false); } }} className="fixed inset-0 z-[70] flex flex-col items-center justify-between bg-[#0a0a0b] px-6 py-20">
      <div className="flex flex-col items-center gap-5 text-center">
        <LogoMark size={112} />
        <h2 id="seifo-call" className="text-2xl font-semibold">Seifo is calling</h2>
        <p className="text-sm text-white/60">Your news for today</p>
      </div>
      <div className="flex gap-16">
        <button onClick={() => setOn(false)} className="flex flex-col items-center gap-2 text-xs text-white/70"><span className="grid h-16 w-16 place-items-center rounded-full bg-red-600 text-white"><PhoneOff className="h-6 w-6" /></span>Not now</button>
        <button ref={answer} onClick={() => { setOn(false); onAnswer(); }} className="flex flex-col items-center gap-2 text-xs text-white/70"><span className="grid h-16 w-16 place-items-center rounded-full bg-emerald-600 text-white"><Phone className="h-6 w-6" /></span>Answer</button>
      </div>
    </div>
  );
}
