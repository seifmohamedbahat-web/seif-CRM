'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUp, ExternalLink, Loader2, Volume2, VolumeX, Check, AlertTriangle, Repeat } from 'lucide-react';
import { cn } from '@/lib/util';
import { confirmToolAction } from '@/actions/admin';
import { ModelSelect } from './ai-ui';
import { asksNews } from '@/lib/wake';
import type { Ask } from './seifo-dock';

type Step = { tool: string; args: Record<string, unknown>; ok: boolean; result: unknown; confirm?: string };
type Msg = { role: 'user' | 'assistant'; content: string; steps?: Step[] };
type SR = { start(): void; stop(): void; abort(): void; lang: string; interimResults: boolean; continuous: boolean; onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };

const SUGGEST = [
  'إيه الأخبار؟',
  'Give me an overview of the pipeline',
  'What is waiting for my approval?',
  'ابحثلي عن ليدز عيادات أسنان في إسكندرية',
  'افتح كروم',
];

function links(step: Step): { href: string; label: string }[] {
  const r = step.result as Record<string, unknown> | null;
  if (!r || typeof r !== 'object') return [];
  const out: { href: string; label: string }[] = [];
  if (typeof r.pr_url === 'string') out.push({ href: r.pr_url, label: 'Open pull request' });
  if (typeof r.url === 'string' && /^https?:/.test(r.url)) out.push({ href: r.url, label: 'Open demo' });
  if (typeof r.vercel_url === 'string') out.push({ href: r.vercel_url, label: 'Vercel project' });
  if (typeof r.repo_url === 'string') out.push({ href: r.repo_url, label: 'GitHub repo' });
  if (typeof r.url === 'string' && step.tool.endsWith('check_preview')) out.push({ href: r.url as string, label: 'Open preview' });
  return out;
}

const GREET = { 'ar-EG': ['أيوه، معاك. محتاج إيه؟', 'سامعك، قول.', 'أيوه يا ريس، اتفضل.'], 'en-US': ['Yes, I am here. What do you need?', 'I am listening.', 'Go ahead.'] };
/** Greetings are short and repeat, so their audio is kept instead of being generated again. */
const spoken = new Map<string, Blob>();

/** The news since it was last read on this device. Null for team members, who get a normal answer instead. */
async function readNews(): Promise<string | null> {
  const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
  const q = new URLSearchParams({ lang: get('seifo.lang') ?? 'ar-EG', since: get('seifo.news') ?? '' });
  const j = await fetch(`/api/news?${q}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) as { text: string; at: string } | null;
  if (j) try { localStorage.setItem('seifo.news', j.at); } catch { /* storage may be blocked */ }
  return j?.text ?? null;
}

/** The best browser voice for a language. Edge has natural Egyptian voices; the list loads a moment after the page. */
async function browserVoice(lang: string) {
  for (let i = 0; i < 10 && !speechSynthesis.getVoices().length; i++) await new Promise((r) => setTimeout(r, 100));
  const same = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2)));
  const score = (v: SpeechSynthesisVoice) => (v.lang.replace('_', '-') === lang ? 2 : 0) + (/natural|google/i.test(v.name) ? 1 : 0) + (/شاكر|shakir|andrew/i.test(v.name) ? 0.5 : 0);
  return same.sort((a, b) => score(b) - score(a))[0];
}

export function SeifoConsole({ mode = 'dock', name = 'Seifo', provider, builder = false, ask }: { mode?: 'dock' | 'page'; name?: string; provider?: string; builder?: boolean; /** Set by the "Hey Seifo" listener. Empty text = greet, then listen. */ ask?: Ask | null }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [speak, setSpeak] = useState(true);
  const [handsFree, setHandsFree] = useState(false);
  const [lang, setLang] = useState<'ar-EG' | 'en-US'>('ar-EG');
  const [voiceOk, setVoiceOk] = useState(true);
  const [speaking, setSpeaking] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const [aiModel, setAiModel] = useState('');
  const modelKey = builder ? 'seifo.model.builder' : 'seifo.model';
  const audio = useRef<HTMLAudioElement | null>(null);
  const sessionId = useRef<string | null>(null);
  const rec = useRef<SR | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const talking = useRef(false); // called by name: answer out loud and keep the conversation going until a silence
  // Speech callbacks fire many renders later, so they go through this to reach the current history and language.
  const now = useRef<{ send: (t: string, voice?: boolean) => void; listen: () => void }>({ send: () => {}, listen: () => {} });
  const handsFreeRef = useRef(handsFree);
  handsFreeRef.current = handsFree;

  useEffect(() => {
    try { const l = localStorage.getItem('seifo.lang'); if (l === 'en-US' || l === 'ar-EG') setLang(l); const s = localStorage.getItem('seifo.speak'); if (s) setSpeak(s === '1'); setAiModel(localStorage.getItem(modelKey) ?? ''); } catch { /* storage may be blocked */ }
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    setVoiceOk(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
  }, [modelKey]);
  // Tell the "Hey Seifo" listener to let go of the microphone while this chat uses it or speaks.
  const micBusy = busy || listening || speaking;
  useEffect(() => { window.dispatchEvent(new CustomEvent('seifo:mic', { detail: micBusy })); return () => { if (micBusy) window.dispatchEvent(new CustomEvent('seifo:mic', { detail: false })); }; }, [micBusy]);
  useEffect(() => () => { audio.current?.pause(); if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); try { rec.current?.abort(); } catch { /* not running */ } }, []);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [msgs, busy, interim]);

  const hush = () => { audio.current?.pause(); if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); setSpeaking(false); };
  const say = useCallback(async (text: string, then?: () => void) => {
    if (!speak && !talking.current) { then?.(); return; }
    audio.current?.pause();
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    const clean = text.replace(/https?:\/\/\S+/g, '').replace(/[*_`#>|]/g, '').trim();
    if (!clean) { then?.(); return; }
    // ElevenLabs when it is connected (200), otherwise the browser's own voice.
    try {
      let clip = spoken.get(clean);
      if (!clip) {
        const r = await fetch('/api/voice', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: clean }) });
        if (r.status === 200) clip = await r.blob();
        if (clip && clean.length < 40) spoken.set(clean, clip);
      }
      if (clip) {
        const src = URL.createObjectURL(clip);
        const a = new Audio(src);
        audio.current = a;
        const end = () => { URL.revokeObjectURL(src); setSpeaking(false); then?.(); };
        a.onended = end;
        setSpeaking(true);
        await a.play();
        return;
      }
    } catch { setSpeaking(false); }
    if (typeof speechSynthesis === 'undefined') { then?.(); return; }
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = /[؀-ۿ]/.test(clean) ? 'ar-EG' : 'en-US';
    const v = await browserVoice(u.lang);
    if (!v) { setVoiceNote(u.lang === 'ar-EG' ? 'This browser has no Arabic voice. Open the CRM in Edge, or connect ElevenLabs.' : 'This browser has no voice.'); then?.(); return; }
    setVoiceNote('');
    u.voice = v;
    u.onstart = () => setSpeaking(true);
    u.onend = () => { setSpeaking(false); then?.(); };
    u.onerror = (e) => { setSpeaking(false); if (e.error === 'not-allowed') setVoiceNote('Click anywhere on the page once so the browser lets Seifo speak.'); then?.(); };
    speechSynthesis.speak(u);
  }, [speak]);

  const send = useCallback(async (text: string, voice = false) => {
    const t = text.trim();
    if (!t || busy) return;
    const next: Msg[] = [...msgs, { role: 'user', content: t }];
    setMsgs(next); setInput(''); setInterim(''); setBusy(true);
    try {
      const told = asksNews(t) ? await readNews() : null; // straight from the database: instant, and it needs no AI key
      if (told) {
        setMsgs((m) => [...m, { role: 'assistant', content: told }]);
        say(told, () => { if (handsFreeRef.current || talking.current) now.current.listen(); });
        return;
      }
      const r = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: next.map(({ role, content }) => ({ role, content })), sessionId: sessionId.current, voice, builder, model: aiModel || undefined }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Request failed');
      sessionId.current = j.sessionId ?? sessionId.current;
      setMsgs((m) => [...m, { role: 'assistant', content: j.reply, steps: j.steps }]);
      say(j.reply, () => { if (handsFreeRef.current || talking.current) now.current.listen(); });
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', content: `${e instanceof Error ? e.message : 'Something went wrong'}` }]);
    } finally { setBusy(false); }
  }, [msgs, busy, say, builder, aiModel]);

  /** Runs a step the agent asked for, then records the outcome in the conversation so the next turn knows about it. */
  const confirmStep = useCallback(async (i: number, j: number, s: Step) => {
    setBusy(true);
    const r = await confirmToolAction(s.tool, s.args);
    setMsgs((m) => [
      ...m.map((x, k) => (k === i ? { ...x, steps: x.steps?.map((y, n) => (n === j ? { ...y, confirm: undefined, ok: r.ok, result: r.ok ? r.data ?? null : r.error } : y)) } : x)),
      { role: 'assistant' as const, content: r.ok ? `${s.confirm}: done.` : `${s.confirm}: ${r.error}` },
    ]);
    setBusy(false);
  }, []);
  const dismissStep = (i: number, j: number) => setMsgs((m) => m.map((x, k) => (k === i ? { ...x, steps: x.steps?.map((y, n) => (n === j ? { ...y, confirm: undefined, ok: false, result: 'Cancelled by you' } : y)) } : x)));

  const stopListening = useCallback(() => { talking.current = false; try { rec.current?.abort(); } catch { /* noop */ } setListening(false); setInterim(''); }, []);

  const startListening = useCallback(() => {
    const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
    const C = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!C) return;
    hush();
    const r = new C();
    r.lang = lang; r.interimResults = true; r.continuous = false;
    let finalText = '';
    r.onresult = (e) => {
      let live = '';
      for (let i = e.resultIndex; i < e.results.length; i++) { const res = e.results[i]; if (res.isFinal) finalText += res[0].transcript; else live += res[0].transcript; }
      setInterim(finalText + live);
    };
    r.onerror = () => { setListening(false); setInterim(''); };
    r.onend = () => { setListening(false); if (finalText.trim()) now.current.send(finalText, true); else { talking.current = false; setInterim(''); } }; // silence ends the conversation
    rec.current = r; setListening(true);
    try { r.start(); } catch { setListening(false); }
  }, [lang]);
  now.current = { send, listen: startListening };

  // A wake-up from "Hey Seifo": answer out loud, then run the command or listen for one.
  const asked = useRef(0);
  useEffect(() => {
    if (!ask || ask.n === asked.current) return;
    asked.current = ask.n;
    talking.current = true;
    if (ask.text) { now.current.send(ask.text, true); return; }
    const l = localStorage.getItem('seifo.lang') === 'en-US' ? 'en-US' : 'ar-EG'; // the saved choice may not be in state yet on first open
    void (async () => {
      const hello = (ask.news && (await readNews())) || GREET[l][ask.n % GREET[l].length];
      setMsgs((m) => [...m, { role: 'assistant', content: hello }]);
      say(hello, () => now.current.listen());
    })();
  }, [ask, say]);

  const toggleMic = () => (listening ? stopListening() : startListening());
  const full = mode === 'page';
  const state = busy ? 'Thinking…' : listening ? 'Listening…' : speaking ? 'Speaking…' : 'Ready';
  const active = busy || listening || speaking;

  const talk = <button type="button" onClick={toggleMic} disabled={!voiceOk} className={listening ? 'btn-danger' : 'btn-ghost'}>{listening ? 'Stop' : 'Talk'}</button>;

  return (
    <div className={cn('flex min-h-0 flex-col', full ? 'h-[calc(100dvh-15rem)] min-h-[480px]' : 'h-full')}>
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className={cn('h-2 w-2 rounded-full', active ? 'bg-amber-400' : 'bg-emerald-400')} />
          <div>
            <div className="text-sm font-semibold leading-none">{name}</div>
            <div className="mt-1 text-xs text-white/60">{state}{provider === 'template' && !aiModel ? ', no AI key' : ''}</div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button className="btn-ghost btn-sm !px-2.5 font-mono" onClick={() => { const n = lang === 'ar-EG' ? 'en-US' : 'ar-EG'; setLang(n); try { localStorage.setItem('seifo.lang', n); } catch { /* ignore */ } }} title="Voice language">{lang === 'ar-EG' ? 'AR' : 'EN'}</button>
          <button className={cn('btn-ghost btn-sm !px-2.5', handsFree && '!border-blue-500/50 !bg-blue-500/15 text-blue-300')} onClick={() => setHandsFree((v) => !v)} title="Hands-free: keeps listening after each answer"><Repeat className="h-3.5 w-3.5" /></button>
          <button className="btn-ghost btn-sm !px-2.5" onClick={() => { setSpeak((v) => { try { localStorage.setItem('seifo.speak', v ? '0' : '1'); } catch { /* ignore */ } return !v; }); talking.current = false; hush(); }} title="Speak answers">{speak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}</button>
        </div>
      </div>

      <div className="flex items-center gap-3 border-b border-white/[0.07] px-4 py-2 text-xs text-white/60">Model<ModelSelect job={builder ? 'code' : 'chat'} value={aiModel} onChange={(v) => { setAiModel(v); try { localStorage.setItem(modelKey, v); } catch { /* ignore */ } }} className="field min-w-0 flex-1 !py-1.5 text-xs" /></div>

      {voiceNote && <p role="status" className="border-b border-white/[0.07] px-4 py-2 text-xs text-amber-200">{voiceNote}</p>}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {msgs.length === 0 && (
          <div className={cn('flex flex-col items-center text-center', full ? 'pt-6' : 'pt-2')}>
            <h3 className="text-lg font-semibold">{lang === 'ar-EG' ? 'محتاج إيه؟' : 'What do you need?'}</h3>
            <p className="mt-2 max-w-md text-sm text-muted">Leads, demos, outreach, numbers, your calendar, or something on this computer. By voice or text, Arabic or English.</p>
            {!voiceOk && <p className="mt-3 flex items-center gap-1.5 text-xs text-amber-300"><AlertTriangle className="h-3.5 w-3.5" /> This browser has no speech recognition. Use Chrome or Edge for voice. Text works everywhere.</p>}
            <div className="mt-5 flex max-w-lg flex-wrap justify-center gap-2">
              {SUGGEST.map((s) => <button key={s} onClick={() => send(s)} className="rounded-lg border border-white/15 px-3 py-2 text-left text-xs text-white/75 transition-colors hover:text-white">{s}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div className={cn('max-w-[92%] space-y-2', m.role === 'user' && 'items-end')}>
              {m.steps?.map((s, j) => (
                <div key={j} className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2">
                  <div className="flex items-center gap-2 font-mono text-xs">
                    <span className="text-white/80">{s.tool.replace(/_/g, ' ')}</span>
                    {s.confirm ? <span className="ml-auto text-amber-300">needs you</span> : s.ok ? <Check className="ml-auto h-3.5 w-3.5 text-emerald-400" /> : <AlertTriangle className="ml-auto h-3.5 w-3.5 text-amber-400" />}
                  </div>
                  {s.confirm && (
                    <div className="mt-2 space-y-2">
                      <div className="text-xs font-semibold text-white/90">{s.confirm}?</div>
                      {Object.entries(s.args).filter(([k]) => k !== 'user_confirmed').map(([k, v]) => <div key={k} dir="auto" className="break-words font-mono text-xs text-white/60">{k}: {typeof v === 'string' ? v : JSON.stringify(v)}</div>)}
                      <div className="flex gap-2">
                        <button className="btn-primary btn-sm" disabled={busy} onClick={() => confirmStep(i, j, s)}>Confirm</button>
                        <button className="btn-ghost btn-sm" disabled={busy} onClick={() => dismissStep(i, j)}>Cancel</button>
                      </div>
                    </div>
                  )}
                  {!s.ok && <div className="mt-1 text-xs text-amber-200/80">{String(s.result)}</div>}
                  {links(s).map((l) => <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="mt-1.5 mr-3 inline-flex items-center gap-1 text-xs font-semibold text-blue-300 hover:underline">{l.label} <ExternalLink className="h-3 w-3" /></a>)}
                </div>
              ))}
              <div dir="auto" className={cn('whitespace-pre-wrap [overflow-wrap:anywhere] rounded-xl px-4 py-2.5 text-sm leading-relaxed', m.role === 'user' ? 'rounded-br-md bg-brand text-white' : 'rounded-bl-md border border-white/[0.08] bg-white/[0.035] text-white/90')}>{m.content}</div>
            </div>
          </div>
        ))}
        {interim && <div className="flex justify-end"><div dir="auto" className="max-w-[92%] rounded-xl rounded-br-md border border-blue-500/30 bg-blue-500/10 px-4 py-2.5 text-sm italic text-blue-100">{interim}</div></div>}
        {busy && <div className="flex items-center gap-2 pl-1 text-xs text-white/60"><Loader2 className="h-3.5 w-3.5 animate-spin" /> working…</div>}
        <div ref={bottom} />
      </div>

      <form className="flex items-center gap-2 border-t border-white/[0.07] p-3" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        {talk}
        <input dir="auto" value={input} onChange={(e) => setInput(e.target.value)} placeholder={lang === 'ar-EG' ? 'اكتب أو اتكلم…' : 'Type or talk…'} className="field !py-3" autoComplete="off" />
        <button className="btn-primary !p-3" disabled={busy || !input.trim()} aria-label="Send"><ArrowUp className="h-4 w-4" /></button>
      </form>
      {full && (
        <div className="px-4 pb-3 text-center text-xs text-white/60">
          Say “Hey Seif, wake up” for the news, or “Hey Seifo” and a command. Turn listening on or off at the bottom of the screen. Voice, models and computer control are in <Link href="/settings/ai" className="underline decoration-white/20 hover:text-white">AI and voice</Link>.
        </div>
      )}
    </div>
  );
}
