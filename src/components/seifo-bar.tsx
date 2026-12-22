'use client';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { AppWindow, Mic, Square } from 'lucide-react';
import { cn } from '@/lib/util';
import { prepareLine } from '@/lib/live-client';
import { loadHello } from '@/lib/voice-client';
import { cairoClock, markRang, rangOn, ringDue, type Rings } from '@/lib/ring-clock';
import { LogoMark } from './logo';
import { STATE, useTalk, useWake } from './seifo-dock';
import { confirmStep, dismissStep, useThread, waiting } from './seifo-thread';

const IDLE = { w: 226, h: 48, round: 48 }, TALK = { w: 380, h: 208, round: 36 };
const tell = (o: object) => fetch('/api/bar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) }).catch(() => null);

/** The small bar on the desktop. It listens for “Hey Seif” while the CRM is closed, and comes to the front only while Seifo talks. */
export function SeifoBar({ ready, voice, rings }: { ready: boolean; voice: string; rings: Rings | null }) {
  const { talk, start, stop } = useTalk(voice, true), thread = useThread(), bus = useRef<BroadcastChannel | null>(null);
  const open = (path?: string) => { if (path) bus.current?.postMessage({ go: path }); void tell({ open: path ?? '/dashboard', keep: !path }); };
  const [ear, , listen] = useWake((news) => { if (news) open(); return start({ news, called: true }); }, true);
  const big = !!talk, size = big ? TALK : IDLE;
  useEffect(() => { bus.current = new BroadcastChannel('seifo'); bus.current.onmessage = (e) => { if (e.data?.close) window.close(); }; const go = (e: Event) => open((e as CustomEvent<string>).detail); window.addEventListener('seifo:go', go); return () => { window.removeEventListener('seifo:go', go); bus.current?.close(); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The window around it belongs to Windows: the CRM cuts it to this size and puts it in its place.
  useLayoutEffect(() => {
    let tries = 0, t: ReturnType<typeof setTimeout>;
    const place = async () => {
      const r = await tell({ place: { ...size, up: big, top: window.outerHeight - window.innerHeight, side: Math.max(0, (window.outerWidth - window.innerWidth) / 2) } }), ok = r?.ok && ((await r.json()) as { ok?: boolean }).ok;
      if (!ok && tries++ < 5) t = setTimeout(place, 1500);
    };
    // Something else made it big again, for example Windows after another screen was plugged in.
    const wrong = () => { if (window.outerWidth > window.screen.availWidth * 0.9) { clearTimeout(t); tries = 0; t = setTimeout(place, 200); } };
    t = setTimeout(place, big ? 0 : 300); window.addEventListener('resize', wrong); return () => { clearTimeout(t); window.removeEventListener('resize', wrong); };
  }, [big]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!ready || talk) return; const f = () => void prepareLine().catch(() => {}), first = setTimeout(() => { f(); void loadHello(voice); }, 800), t = setInterval(f, 5 * 60_000); return () => { clearTimeout(first); clearInterval(t); }; }, [ready, voice, talk === null]); // eslint-disable-line react-hooks/exhaustive-deps
  // With the CRM closed, the bar opens it at the time of a call, and the window rings. An open window rings first and is marked, so this one stays quiet.
  const plan = JSON.stringify(rings);
  useEffect(() => { const r = JSON.parse(plan) as Rings | null; if (!r) return; const t = setInterval(() => { const now = cairoClock(new Date(Date.now() - 60_000)), k = ringDue(r, now, rangOn); if (k) { markRang(k); open(`/dashboard?call=${k}`); } }, 30_000); return () => clearInterval(t); }, [plan]); // eslint-disable-line react-hooks/exhaustive-deps
  const allow = () => navigator.mediaDevices?.getUserMedia({ audio: true }).then((s) => { s.getTracks().forEach((t) => t.stop()); listen(); }, () => {});
  const ask = talk && thread.length ? waiting() : null;
  const state = talk ? STATE[talk.state] : ear === 'on' ? 'Hey Seif' : ear === 'blocked' ? 'Allow the microphone' : ear === 'resting' ? 'Press to talk' : 'Seifo';
  const move = (e: React.PointerEvent) => { if (e.button === 0 && !(e.target as Element).closest('button')) void tell({ move: true, up: big }); };
  return (
    <main style={{ width: size.w, height: size.h, borderRadius: size.round / 2 }} className="flex select-none flex-col overflow-hidden border border-line2 bg-bg text-sm">
      <div onPointerDown={move} title="Hold and drag to move it" className="flex h-[46px] shrink-0 cursor-grab items-center gap-2.5 pl-1.5 pr-1.5 active:cursor-grabbing">
        <span className="relative shrink-0"><LogoMark size={34} /><span aria-label={talk ? 'Talking' : ear === 'on' ? 'Listening' : 'Not listening'} role="img" className={cn('absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-bg', talk ? 'animate-pulse bg-blue-400' : ear === 'on' ? 'bg-emerald-400' : ear === 'blocked' ? 'bg-amber-400' : 'bg-white/40')} /></span>
        <span className="min-w-0 flex-1 truncate font-medium">{state}</span>
        <button type="button" onClick={() => open()} aria-label="Open the CRM window" title="Open the CRM window" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/60 hover:bg-tint2 hover:text-white"><AppWindow className="h-4 w-4" /></button>
        <button type="button" onClick={() => { if (talk) return stop(); if (ear === 'blocked') return void allow(); if (ear === 'resting') listen(); void start(); }} aria-label={talk ? 'Stop' : 'Talk'} title={talk ? 'Stop' : 'Talk'} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand hover:bg-blue-700">{talk ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-4 w-4" />}</button>
      </div>
      {talk && (
        <div className="min-h-0 flex-1 overflow-y-auto border-t border-line px-3.5 py-2.5">
          {talk.said && <p dir="auto" className="line-clamp-2 text-xs text-white/60">{talk.said}</p>}
          {talk.answer && <p dir="auto" className="mt-1 leading-relaxed">{talk.answer}</p>}
          {ask && talk.state !== 'thinking' && <div className="mt-2 flex items-center gap-2"><span className="min-w-0 flex-1 text-xs">{ask.step.confirm}?</span><button className="btn-primary btn-sm" onClick={() => { stop(); void confirmStep(ask.i, ask.j); }}>Confirm</button><button className="btn-ghost btn-sm" onClick={() => { dismissStep(ask.i, ask.j); stop(); }}>Cancel</button></div>}
          {talk.note && <p className="mt-1 text-xs text-amber-200">{talk.note}</p>}
        </div>
      )}
    </main>
  );
}
