'use client';
import { useEffect, useRef, useState } from 'react';
import { Maximize2, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogoMark } from './logo';
import { SeifoConsole } from './seifo-console';
import { SeifoCall } from './seifo-call';
import { useToast } from './toast';
import { heardWake, heardWakeUp } from '@/lib/wake';

/** One wake-up. `news` = read the news first. */
export type Ask = { text: string; n: number; news?: boolean };

type Rec = { start(): void; abort(): void; lang: string; continuous: boolean; interimResults: boolean; onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };

/** Keeps the microphone open for the wake word only, and lets go of it while a chat listens or speaks. */
function useWake(on: boolean, onWake: (rest: string, news?: boolean) => void, onBlocked: () => void) {
  const cb = useRef({ onWake, onBlocked });
  cb.current = { onWake, onBlocked };
  const [busy, setBusy] = useState(false);
  useEffect(() => { const f = (e: Event) => setBusy(!!(e as CustomEvent).detail); window.addEventListener('seifo:mic', f); return () => window.removeEventListener('seifo:mic', f); }, []);
  useEffect(() => {
    if (!on || busy) return;
    const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    const C = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!C) { cb.current.onBlocked(); return; }
    let live = true, timer: ReturnType<typeof setTimeout> | undefined;
    const r = new C();
    r.lang = localStorage.getItem('seifo.lang') === 'en-US' ? 'en-US' : 'ar-EG';
    r.continuous = true; r.interimResults = true;
    r.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) { 
      const said = e.results[i][0].transcript;
      // "Wake up" is complete the moment it is heard. A name may be followed by a command, so that one waits for the end of the sentence.
      const up = heardWakeUp(said), rest = up ? '' : e.results[i].isFinal ? heardWake(said) : null;
      if (live && (up || rest !== null)) { live = false; r.abort(); cb.current.onWake(rest ?? '', up); return; }
    } };
    r.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { live = false; cb.current.onBlocked(); } };
    r.onend = () => { if (live) timer = setTimeout(() => { try { r.start(); } catch { /* already running */ } }, 400); };
    try { r.start(); } catch { /* already running */ }
    return () => { live = false; clearTimeout(timer); try { r.abort(); } catch { /* not running */ } };
  }, [on, busy]);
}

export function SeifoDock({ provider, callAt }: { provider: string; /** Owner only: when Seifo rings inside the CRM. undefined = never. */ callAt?: string | null }) {
  const [open, setOpen] = useState(false);
  const [wake, setWake] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const toast = useToast();
  const path = usePathname();
  useEffect(() => { try { setWake(localStorage.getItem('seifo.wake') === '1'); } catch { /* storage may be blocked */ } }, []);
  const turn = (v: boolean) => { setWake(v); try { localStorage.setItem('seifo.wake', v ? '1' : '0'); } catch { /* ignore */ } };
  const wakeUp = (text: string, news?: boolean) => { setOpen(true); setAsk((a) => ({ text, news, n: (a?.n ?? 0) + 1 })); };
  useWake(wake, wakeUp, () => { turn(false); toast('The microphone is blocked, or this browser has no speech recognition. Use Chrome or Edge.', false); });
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); setOpen((o) => !o); } if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  return (
    <>
      {callAt !== undefined && <SeifoCall at={callAt} onAnswer={() => wakeUp('', true)} />}
      {open && (
        <div className="fixed bottom-[calc(var(--tabs)+4.75rem)] right-4 z-50 flex h-[min(640px,calc(100dvh-var(--tabs)-8rem))] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-white/10 bg-[#0b0b0c] shadow-xl sm:right-6">
          <div className="flex justify-end gap-1 px-3 pt-2">
            {path !== '/seifo' && <Link href="/seifo" className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white" aria-label="Open full screen"><Maximize2 className="h-4 w-4" /></Link>}
            <button onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white" aria-label="Close"><X className="h-4 w-4" /></button>
          </div>
          <div className="min-h-0 flex-1"><SeifoConsole provider={provider} ask={ask} /></div>
        </div>
      )}
      <div className="fixed bottom-[calc(var(--tabs)+0.75rem)] right-4 z-40 flex items-stretch sm:bottom-[calc(var(--tabs)+1.25rem)] overflow-hidden rounded-lg border border-white/15 bg-[#0d0d0e] text-sm font-medium sm:right-6">
        <button onClick={() => turn(!wake)} aria-pressed={wake} title="When on, say “Hey Seif, wake up” / «هي سيف ويك اب» for the news, or “Hey Seifo” / «يا سيفو» and a command. Chrome and Edge send the sound to Google or Microsoft to turn it into text." className="flex items-center gap-2 border-r border-white/15 px-3 text-xs text-white/70 hover:bg-[#161617]"><span className={`h-2 w-2 rounded-full ${wake ? 'bg-emerald-400' : 'bg-white/25'}`} /><span className="sr-only sm:not-sr-only">{wake ? 'Say “Hey Seif, wake up”' : '“Hey Seif” is off'}</span></button>
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Ctrl+J" className="flex items-center gap-2.5 p-2 hover:bg-[#161617] sm:pr-4"><LogoMark size={28} /><span className="sr-only sm:not-sr-only">Ask Seifo</span></button>
      </div>
    </>
  );
}
