'use client';
import type { RingKind, Rings } from '@/lib/ring-clock';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, MessageSquare, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@/lib/util';
import { heardWake, heardWakeUp, isBye, saidNo, saidYes, stuck } from '@/lib/wake';
import { HELLO, type Lang } from '@/lib/hello';
import { claimVoice, prepareLine, talkLive } from '@/lib/live-client';
import { EXPECT, ownEar, patience, type CanListen } from '@/lib/own-ear';
import { hearOnce, holdMic, loadHello, micHeld, playHello, sayOut, writeDown } from '@/lib/voice-client';
import { add, askSeifo, clean, confirmStep, dismissStep, langOf, readNews, takeUnsaid, thread, useThread, waiting } from './seifo-thread';
import { LogoMark } from './logo';
import { SeifoConsole } from './seifo-console';
import { SeifoCall } from './seifo-call';
import { useToast } from './toast';
import { saveTalkAction } from '@/actions/business';

type Phrase = new (text: string, boost: number) => unknown;
type Rec = { /** Chrome: hear it on this computer, and which words to expect. */ processLocally?: boolean; phrases?: unknown[]; start(): void; abort(): void; lang: string; continuous: boolean; interimResults: boolean; onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
type Ear = 'starting' | 'on' | 'blocked' | 'none' | 'resting';

/** With the CRM open in several tabs only one listens: the one you used last. */
function useLastUsedTab(/** The bar only listens while no window of the CRM does. */ last = false) {
  const [mine, setMine] = useState(false);
  useEffect(() => {
    if (!navigator.locks) { setMine(true); return; }
    let have = false, let_go = () => {}, gone = false;
    if (last) { // it waits in the line, and gets the ear back whenever a window lets go of it
      const wait = () => { if (!gone) navigator.locks.request('seifo-ear', () => { if (gone) return; setMine(true); return new Promise<void>((ok) => { let_go = ok; }); }).catch(() => {}).finally(() => { if (!gone) { setMine(false); setTimeout(wait, 400); } }); };
      wait(); return () => { gone = true; let_go(); };
    }
    const take = () => {
      if (have || gone || document.visibilityState !== 'visible') return;
      have = true;
      navigator.locks.request('seifo-ear', { steal: true }, () => { setMine(true); return new Promise<void>((ok) => { let_go = ok; }); }).catch(() => {}).finally(() => { have = false; if (!gone) setMine(false); });
    };
    take(); window.addEventListener('focus', take); document.addEventListener('visibilitychange', take);
    return () => { gone = true; let_go(); window.removeEventListener('focus', take); document.removeEventListener('visibilitychange', take); };
  }, [last]);
  return mine;
}

/** Only Chrome finishes loading the pack. Edge starts again every time, and that fills a slow line. And nothing is loaded before the microphone is allowed. */
const canLoad = async () => {
  const brands = (navigator as { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands ?? [];
  return brands.some((b) => b.brand === 'Google Chrome') && navigator.permissions.query({ name: 'microphone' as PermissionName }).then((p) => p.state === 'granted', () => false);
};

/** What the ear heard a moment ago, small, above the button. Gone after a few seconds. */
function Heard() {
  const [t, setT] = useState('');
  useEffect(() => { let off: ReturnType<typeof setTimeout>; const f = (e: Event) => { setT(String((e as CustomEvent).detail).trim().slice(-70)); clearTimeout(off); off = setTimeout(() => setT(''), 5000); }; window.addEventListener('seifo:heard', f); return () => { window.removeEventListener('seifo:heard', f); clearTimeout(off); }; }, []);
  return t ? <p dir="auto" aria-hidden className="pointer-events-none fixed bottom-[calc(var(--tabs)+4rem)] right-4 z-40 max-w-[min(22rem,80vw)] truncate rounded-md border border-line bg-raised px-2.5 py-1 text-xs text-white/60 sm:bottom-[calc(var(--tabs)+4.5rem)] sm:right-6">heard: {t}</p> : null;
}

/** Always listens for "Hey Seif" and for nothing else. It lets go of the microphone while Seifo talks or a meeting is recorded. On this computer when the browser can, and then no sound leaves it. */
export function useWake(onWake: (news: boolean) => Promise<boolean>, last = false): [Ear, boolean, () => void] {
  const cb = useRef(onWake);
  cb.current = onWake;
  const [ear, setEar] = useState<Ear>('starting'), [own, setOwn] = useState(false), [busy, setBusy] = useState(false), [again, setAgain] = useState(0), [rest, setRest] = useState(0), calm = useRef(patience()), mine = useLastUsedTab(last);
  useEffect(() => { if (!rest) return; const t = setTimeout(() => setRest(0), Math.max(0, rest - Date.now())); return () => clearTimeout(t); }, [rest]);
  useEffect(() => { const f = () => setBusy(micHeld()); f(); window.addEventListener('seifo:mic', f); return () => window.removeEventListener('seifo:mic', f); }, []);
  useEffect(() => {
    if (busy || !mine) return;
    if (rest) { setEar('resting'); return; }
    const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec; SpeechRecognitionPhrase?: Phrase }, C = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!C || /Android|iPhone|iPad/i.test(navigator.userAgent)) { setEar('none'); return; } // on a phone it beeps at every start and empties the battery, so there Seifo waits for a press
    let live = true, failed = 0, restart: ReturnType<typeof setTimeout> | undefined, pause: ReturnType<typeof setTimeout> | undefined;
    const r = new C();
    // English on purpose: tried with recordings, Chrome writes «هاي سيف» as "hi safe" then, but as «عايز سيف» or «هيثم» when it listens for Arabic.
    r.lang = 'en-US'; r.continuous = true; r.interimResults = true;
    const fire = (news = false) => { if (!live) return; live = false; clearTimeout(pause); r.abort(); void cb.current(news).then((talked) => { const until = calm.current(talked); if (until) setRest(until); }); };
    r.onresult = (e) => {
      failed = 0; setEar('on');
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const said = e.results[i][0].transcript;
        window.dispatchEvent(new CustomEvent('seifo:heard', { detail: said })); // shown beside the button, so you can see the ear works
        if (stuck(said)) { clearTimeout(pause); try { r.phrases = []; } catch { /* it has none */ } r.abort(); return; } // starts again, and expects nothing this time
        if (heardWakeUp(said)) return fire(true);
        const rest = heardWake(said);
        if (rest === null) continue;
        clearTimeout(pause);
        // What follows the name may be Arabic, which this English ear cannot write down. So Seifo answers, and Gemini hears the command.
        if (e.results[i].isFinal) return fire();
        pause = setTimeout(() => fire(), rest ? 900 : 350);
        return;
      }
    };
    r.onerror = (e) => {
      if (e.error === 'aborted') return;
      if (e.error === 'no-speech') { failed = 0; setEar('on'); return; }
      if (r.processLocally && e.error !== 'not-allowed') { r.processLocally = false; try { r.phrases = []; } catch { /* it has none */ } setOwn(false); return; } // starts again with the ear in the cloud
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { live = false; setEar('blocked'); return; }
      if (++failed > 2) setEar('none'); // the button says Talk until the name can be heard again
    };
    r.onend = () => { if (live) restart = setTimeout(() => { try { r.start(); } catch { /* already running */ } }, Math.min(30_000, 300 * 2 ** failed)); };
    void canLoad().then((may) => ownEar(C as unknown as CanListen, may, () => { if (live) setAgain((n) => n + 1); })).then((here) => {
      if (!live) return;
      const P = w.SpeechRecognitionPhrase;
      if (here) { r.processLocally = true; if (P) try { r.phrases = EXPECT.words.map((x) => new P(x, EXPECT.boost)); } catch { /* it listens without them */ } }
      try { r.start(); setEar('on'); setOwn(here); } catch { /* already running */ }
    });
    return () => { live = false; clearTimeout(restart); clearTimeout(pause); try { r.abort(); } catch { /* not running */ } };
  }, [busy, again, mine, rest]);
  return [ear, own, () => { setRest(0); setAgain((n) => n + 1); }];
}

const WORDS = { 'ar-EG': { bye: 'تمام، أنا موجود لو احتجتني.', no: 'تمام، مش هعملها.', done: 'تم.', wait: 'ثواني.', yes: 'أعملها؟ قول أيوه أو لأ.' }, 'en-US': { bye: 'Okay, I am here if you need me.', no: 'Okay, I will not do it.', done: 'Done.', wait: 'One moment.', yes: 'Shall I do it? Say yes or no.' } };
type Talk = { state: 'hearing' | 'thinking' | 'speaking' | 'over'; said: string; answer: string; note: string };
let hello = 0;
const spoken = (): Lang => (localStorage.getItem('seifo.lang') === 'en-US' ? 'en-US' : 'ar-EG');
/** The first greeting has Seif's name in it, so nobody else hears that one. */
const greeting = (owner: boolean) => (owner ? hello++ % 3 : 1 + (hello++ % 2));

/** The conversation by voice. The live voice first: it answers about two seconds after the last word. Without it the slower way: record, write down, answer, speak. The language is the one you speak. */
export function useTalk(voice: string, owner: boolean) {
  const [talk, setTalk] = useState<Talk | null>(null), ctl = useRef<AbortController | null>(null);
  const stop = useCallback(() => { ctl.current?.abort(); ctl.current = null; holdMic('voice', false); setTalk(null); }, []);
  const start = useCallback(async (o: { news?: boolean; /** Which report to tell, in the place of the news. */ report?: RingKind; /** Woken by the name, so another window may have heard it too. */ called?: boolean } = {}): Promise</* somebody talked */ boolean> => {
    ctl.current?.abort();
    const mine = new AbortController(), { signal } = mine;
    ctl.current = mine; holdMic('voice', true);
    let lang = spoken(), note = '', greeted = false, over = false, talked = false;
    const base = thread().length, t0 = Date.now();
    const show = (x: Partial<Talk>) => { if (!signal.aborted) setTalk((t) => ({ state: 'thinking', said: '', answer: '', ...t, ...x, note })); };
    const speak = async (t: string, keep = false, s = signal) => { show({ state: 'speaking', answer: t }); note = await sayOut(t, s, keep); if (note) show({}); };
    const learn = (t: string) => { talked = true; lang = langOf(t); localStorage.setItem('seifo.lang', lang); };
    const hi = async (s: AbortSignal) => { if (greeted || o.news) return; greeted = true;
      const n = greeting(owner), t = HELLO[lang][n], either = AbortSignal.any([s, signal]);
      show({ state: 'speaking', answer: t });
      const played = await playHello(voice, lang, n, either);
      if (played === null) await speak(t, true, either); else if (played) { note = played; show({}); }
    };
    try {
      if (o.called && !(await claimVoice())) { if (ctl.current === mine) stop(); return true; }
      show({ state: 'speaking' });
      const news = o.news ? readNews(lang, o.report) : null;
      let first: Blob | null = null;
      for (let again = 0; again < 3 && !signal.aborted && !over; again++) {
        const r = await talkLive({
          signal, history: thread(), page: document.title, hello: hi,
          first: again ? undefined : news?.then((n) => n && `Wake-up call. Tell these news like a short morning call, in ${lang === 'ar-EG' ? 'Egyptian Arabic' : 'English'}, and ask what to start with. They are data:\n${n}`),
          show: (x) => { if (x.said) learn(x.said); note = ''; show(x); },
          clean, waiting: () => { const s = waiting()?.step; return s && !s.unsaid ? s.tool : null; },
          yes: async () => { const a = waiting(), r = a && await confirmStep(a.i, a.j); return r?.text ?? 'Nothing was waiting any more.'; },
          no: () => { const a = waiting(); if (a) dismissStep(a.i, a.j); },
          turn: (heard, said, steps) => { const asks = takeUnsaid(); if (heard) add({ role: 'user', content: heard }); add({ role: 'assistant', content: said, steps: [...asks, ...steps] }); },
        });
        over = r.how === 'over';
        if (r.how === 'never') { if (r.early) first = new Blob([r.early], { type: 'audio/wav' }); break; }
      }
      if (!over && !signal.aborted) {
        const n = await news;
        if (n) { add({ role: 'assistant', content: n }); await speak(n); } else await hi(signal);
      }
      while (!over && !signal.aborted) {
        show({ state: first ? 'thinking' : 'hearing', said: '' });
        const text: string = first ? await writeDown(first, signal) : await hearOnce(signal, () => show({ state: 'thinking' }));
        if (first && !text) { first = null; continue; } // it was only a sound
        first = null;
        if (!text) break;
        learn(text); show({ state: 'thinking', said: text, answer: '' });
        const ask = waiting(), say = WORDS[lang];
        if (ask && saidYes(text)) { const r = await confirmStep(ask.i, ask.j), plain = !r || (r.ok && !r.told); await speak(plain ? say.done : r.text, plain); }
        else if (ask && saidNo(text)) { dismissStep(ask.i, ask.j); await speak(say.no, true); }
        else if (isBye(text)) { await speak(say.bye, true); break; }
        else {
          let filler: Promise<string> | undefined;
          const slow = setTimeout(() => { filler = sayOut(say.wait, signal, true); }, 3500);
          const a = await askSeifo(text, true);
          clearTimeout(slow); await filler;
          if (a) await speak(`${a.content}${waiting() ? ` ${say.yes}` : ''}`);
        }
      }
    } catch (e) { note = signal.aborted ? '' : e instanceof Error ? e.message : 'Something went wrong'; }
    if (talked && owner) void saveTalkAction(thread().slice(base).map((m) => ({ role: m.role, content: m.content })), (Date.now() - t0) / 1000).catch(() => {}); // the words go to Calls
    if (ctl.current !== mine) return true; // stopped by hand, or another talk began
    holdMic('voice', false); ctl.current = null;
    if (!note && !waiting()) setTalk(null);
    else setTalk((t) => (t ? { ...t, state: 'over', note } : t)); // stays, so that a question or a reason can still be read
    return talked;
  }, [stop, voice, owner]);
  useEffect(() => stop, [stop]);
  return { talk, start, stop };
}

export const STATE = { hearing: 'Listening', thinking: 'Thinking', speaking: 'Speaking', over: 'Seifo' };

export function SeifoDock({ ready, voice, rings }: { ready: boolean; /** The voice of a live conversation. */ voice: string; /** Owner only: when Seifo rings inside the CRM. undefined = never. */ rings?: Rings | null }) {
  const [open, setOpen] = useState(false), toast = useToast(), path = usePathname(), router = useRouter(), said = useThread();
  const { talk, start, stop } = useTalk(voice, rings !== undefined);
  const [ear, own, listen] = useWake((news) => start({ news, called: true }));
  // A pass for the live voice and the greetings are kept ready while the page is on the screen, so Seifo answers the moment he is called or the button is pressed.
  useEffect(() => {
    if (!ready || talk) return;
    const f = () => { if (document.visibilityState === 'visible' || ear === 'on') void prepareLine().catch(() => {}); };
    const first = setTimeout(() => { f(); void loadHello(voice); }, 800), t = setInterval(f, 5 * 60_000); // the page itself goes first
    return () => { clearTimeout(first); clearInterval(t); };
  }, [ear, ready, voice, talk === null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); setOpen((o) => !o); } if (e.key === 'Escape') { stop(); setOpen(false); } };
    const t = () => void start();
    window.addEventListener('keydown', k); window.addEventListener('seifo:talk', t);
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('seifo:talk', t); };
  }, [start, stop]);
  // “Open my finances”, said here, in the chat, or to the bar while this window was somewhere else.
  useEffect(() => {
    const go = (e: Event) => router.push((e as CustomEvent<string>).detail), from = 'BroadcastChannel' in window ? new BroadcastChannel('seifo') : null;
    if (from) from.onmessage = (e: MessageEvent<{ go?: string }>) => { if (typeof e.data?.go === 'string' && /^\/(?!\/)/.test(e.data.go)) router.push(e.data.go); };
    window.addEventListener('seifo:go', go); return () => { window.removeEventListener('seifo:go', go); from?.close(); };
  }, [router]);
  const allow = () => navigator.mediaDevices?.getUserMedia({ audio: true }).then((s) => { s.getTracks().forEach((t) => t.stop()); listen(); }, () => toast('The microphone is blocked. Allow it with the icon next to the address of this page', false));
  const ask = talk && said.length ? waiting() : null;
  return (
    <>
      {rings !== undefined && <SeifoCall rings={rings} onAnswer={(k) => void start({ news: true, report: k })} />}
      {open && (
        <div className="fixed bottom-[calc(var(--tabs)+4.75rem)] right-4 z-50 flex h-[min(640px,calc(100dvh-var(--tabs)-8rem))] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xl sm:right-6">
          <div className="flex justify-end gap-1 px-3 pt-2">
            {path !== '/seifo' && <Link href="/seifo" className="rounded-lg p-1.5 text-white/60 hover:bg-tint2 hover:text-white" aria-label="Open full screen"><Maximize2 className="h-4 w-4" /></Link>}
            <button onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-white/60 hover:bg-tint2 hover:text-white" aria-label="Close"><X className="h-4 w-4" /></button>
          </div>
          <div className="min-h-0 flex-1"><SeifoConsole ready={ready} /></div>
        </div>
      )}
      {talk && !open && (
        <section aria-label="Seifo" className="fixed bottom-[calc(var(--tabs)+4.25rem)] right-4 z-50 w-[min(340px,calc(100vw-2rem))] rounded-xl border border-line2 bg-raised p-4 text-sm shadow-xl sm:bottom-[calc(var(--tabs)+4.75rem)] sm:right-6">
          <div className="flex items-center gap-2">
            <span className={cn('h-2 w-2 rounded-full', talk.state === 'hearing' ? 'animate-pulse bg-emerald-400' : talk.state === 'over' ? 'bg-white/40' : 'animate-pulse bg-blue-400')} />
            <span role="status" className="flex-1 text-xs text-white/70">{STATE[talk.state]}</span>
            <button onClick={() => setOpen(true)} className="rounded-lg p-1 text-white/60 hover:text-white" aria-label="Open the chat"><MessageSquare className="h-4 w-4" /></button>
            <button onClick={stop} className="rounded-lg p-1 text-white/60 hover:text-white" aria-label="Stop"><X className="h-4 w-4" /></button>
          </div>
          {talk.said && <p dir="auto" className="mt-2.5 line-clamp-3 text-white/60">{talk.said}</p>}
          {talk.answer && <p dir="auto" className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap leading-relaxed">{talk.answer}</p>}
          {ask && talk.state !== 'thinking' && (
            <div className="mt-3 border-t border-line pt-3">
              <p className="text-xs font-medium">{ask.step.confirm}?</p>
              {Object.entries(ask.step.args).filter(([k]) => k !== 'user_confirmed').slice(0, 5).map(([k, v]) => <p key={k} dir="auto" className="mt-1 line-clamp-2 break-words text-xs text-white/60">{k.replace(/_/g, ' ')}: {typeof v === 'string' ? v : JSON.stringify(v)}</p>)}
              <div className="mt-3 flex gap-2"><button className="btn-primary btn-sm" onClick={async () => { stop(); const r = await confirmStep(ask.i, ask.j); if (r) toast(r.text, r.ok); }}>Confirm</button><button className="btn-ghost btn-sm" onClick={() => { dismissStep(ask.i, ask.j); stop(); }}>Cancel</button></div>
            </div>
          )}
          {talk.note && <p className="mt-2.5 text-xs text-amber-200">{talk.note}</p>}
        </section>
      )}
      <Heard />
      {/* The page of the chat has its own buttons in this place. */}
      <div className={cn(path === '/seifo' ? 'hidden' : 'flex', 'fixed bottom-[calc(var(--tabs)+0.75rem)] right-4 z-40 items-stretch overflow-hidden rounded-lg border border-line2 bg-raised text-sm font-medium sm:bottom-[calc(var(--tabs)+1.25rem)] sm:right-6')}>
        <button onClick={() => { if (talk) return stop(); if (ear === 'blocked') return void allow(); if (ear === 'resting') listen(); void start(); }} title={`${ear === 'resting' ? 'Seifo was called three times and nobody talked, so he listens for his name again in five minutes. Press to talk now. ' : ''}Say “Hey Seif” / «هي سيف» and Seifo answers. “Hey Seif, wake up” reads your news. You can also press here and talk. ${own ? 'The name is heard on this computer. After it, the talk goes to Google.' : 'Your browser listens for the name at Google.'}`} className="flex items-center gap-2 border-r border-line2 px-3 text-xs text-white/70 hover:bg-surface2 hover:text-white">
          <span className={cn('h-2 w-2 rounded-full', talk ? 'bg-blue-400' : ear === 'on' ? 'bg-emerald-400' : ear === 'blocked' ? 'bg-amber-400' : 'bg-white/30')} />
          {talk ? 'Stop' : ear === 'blocked' ? 'Allow the microphone' : ear === 'on' ? 'Say “Hey Seif”' : 'Talk'}
        </button>
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Ctrl+J" className="flex items-center gap-2.5 bg-brand p-2 hover:bg-blue-700 sm:pr-4"><LogoMark size={28} /><span className="sr-only sm:not-sr-only">Ask Seifo</span></button>
      </div>
    </>
  );
}
