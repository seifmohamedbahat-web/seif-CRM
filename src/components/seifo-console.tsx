'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUp, ExternalLink, Loader2, Mic, MicOff, Square, Volume2, VolumeX, Wrench, Check, AlertTriangle, Repeat } from 'lucide-react';
import { cn } from '@/lib/util';
import { confirmToolAction } from '@/actions/admin';

type Step = { tool: string; args: Record<string, unknown>; ok: boolean; result: unknown; confirm?: string };
type Msg = { role: 'user' | 'assistant'; content: string; steps?: Step[] };
type SR = { start(): void; stop(): void; abort(): void; lang: string; interimResults: boolean; continuous: boolean; onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };

const SUGGEST = [
  'Give me an overview of the pipeline',
  'What is waiting for my approval?',
  'ابحثلي عن ليدز عيادات أسنان في إسكندرية',
  'Find Instagram leads for interior designers in Alexandria',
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

export function SeifoConsole({ mode = 'dock', name = 'Seifo', provider, builder = false }: { mode?: 'dock' | 'page'; name?: string; provider?: string; builder?: boolean }) {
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
  const sessionId = useRef<string | null>(null);
  const rec = useRef<SR | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const handsFreeRef = useRef(handsFree);
  handsFreeRef.current = handsFree;

  useEffect(() => {
    try { const l = localStorage.getItem('seifo.lang'); if (l === 'en-US' || l === 'ar-EG') setLang(l); const s = localStorage.getItem('seifo.speak'); if (s) setSpeak(s === '1'); } catch { /* storage may be blocked */ }
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    setVoiceOk(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
  }, []);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [msgs, busy, interim]);

  const say = useCallback((text: string, then?: () => void) => {
    if (!speak || typeof speechSynthesis === 'undefined') { then?.(); return; }
    speechSynthesis.cancel();
    const clean = text.replace(/https?:\/\/\S+/g, '').replace(/[*_`#>|]/g, '').trim();
    if (!clean) { then?.(); return; }
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = /[؀-ۿ]/.test(clean) ? 'ar-EG' : 'en-US';
    const v = speechSynthesis.getVoices().find((x) => x.lang.toLowerCase().startsWith(u.lang.slice(0, 2).toLowerCase()));
    if (v) u.voice = v;
    u.onstart = () => setSpeaking(true);
    u.onend = () => { setSpeaking(false); then?.(); };
    u.onerror = () => { setSpeaking(false); then?.(); };
    speechSynthesis.speak(u);
  }, [speak]);

  const send = useCallback(async (text: string, voice = false) => {
    const t = text.trim();
    if (!t || busy) return;
    const next: Msg[] = [...msgs, { role: 'user', content: t }];
    setMsgs(next); setInput(''); setInterim(''); setBusy(true);
    try {
      const r = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: next.map(({ role, content }) => ({ role, content })), sessionId: sessionId.current, voice, builder }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Request failed');
      sessionId.current = j.sessionId ?? sessionId.current;
      setMsgs((m) => [...m, { role: 'assistant', content: j.reply, steps: j.steps }]);
      say(j.reply, () => { if (handsFreeRef.current) startListening(); });
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', content: `⚠️ ${e instanceof Error ? e.message : 'Something went wrong'}` }]);
    } finally { setBusy(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msgs, busy, say, builder]);

  /** Runs a step the agent asked for, then records the outcome in the conversation so the next turn knows about it. */
  const confirmStep = useCallback(async (i: number, j: number, s: Step) => {
    setBusy(true);
    const r = await confirmToolAction(s.tool, s.args);
    setMsgs((m) => [
      ...m.map((x, k) => (k === i ? { ...x, steps: x.steps?.map((y, n) => (n === j ? { ...y, confirm: undefined, ok: r.ok, result: r.ok ? r.data ?? null : r.error } : y)) } : x)),
      { role: 'assistant' as const, content: r.ok ? `✓ ${s.confirm}: done.` : `⚠️ ${s.confirm}: ${r.error}` },
    ]);
    setBusy(false);
  }, []);
  const dismissStep = (i: number, j: number) => setMsgs((m) => m.map((x, k) => (k === i ? { ...x, steps: x.steps?.map((y, n) => (n === j ? { ...y, confirm: undefined, ok: false, result: 'Cancelled by you' } : y)) } : x)));

  const stopListening = useCallback(() => { try { rec.current?.abort(); } catch { /* noop */ } setListening(false); setInterim(''); }, []);

  const startListening = useCallback(() => {
    const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
    const C = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!C) return;
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    const r = new C();
    r.lang = lang; r.interimResults = true; r.continuous = false;
    let finalText = '';
    r.onresult = (e) => {
      let live = '';
      for (let i = e.resultIndex; i < e.results.length; i++) { const res = e.results[i]; if (res.isFinal) finalText += res[0].transcript; else live += res[0].transcript; }
      setInterim(finalText + live);
    };
    r.onerror = () => { setListening(false); setInterim(''); };
    r.onend = () => { setListening(false); if (finalText.trim()) send(finalText, true); else setInterim(''); };
    rec.current = r; setListening(true);
    try { r.start(); } catch { setListening(false); }
  }, [lang, send]);

  const toggleMic = () => (listening ? stopListening() : startListening());
  const full = mode === 'page';
  const state = busy ? 'Thinking…' : listening ? 'Listening…' : speaking ? 'Speaking…' : 'Ready';
  const orbActive = busy || listening || speaking;

  const Orb = useMemo(() => (
    <button onClick={toggleMic} disabled={!voiceOk} aria-label={listening ? 'Stop listening' : 'Talk to Seifo'}
      className={cn('relative flex items-center justify-center rounded-full outline-none transition', full ? 'h-28 w-28' : 'h-16 w-16', !voiceOk && 'opacity-40')}>
      {orbActive && <span className="absolute inset-0 animate-ring rounded-full bg-blue-500/40" />}
      <span className={cn('absolute inset-0 rounded-full bg-gradient-to-br from-blue-400 via-blue-600 to-cyan-400 shadow-glow-lg', orbActive && 'animate-orb')} />
      <span className="absolute inset-[2px] rounded-full bg-[#0b0b0c]" />
      <span className="relative text-blue-300">{listening ? <Square className={full ? 'h-7 w-7' : 'h-5 w-5'} fill="currentColor" /> : busy ? <Loader2 className={cn('animate-spin', full ? 'h-8 w-8' : 'h-6 w-6')} /> : <Mic className={full ? 'h-8 w-8' : 'h-6 w-6'} />}</span>
    </button>
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [listening, busy, orbActive, voiceOk, full, startListening]);

  return (
    <div className={cn('flex min-h-0 flex-col', full ? 'h-[calc(100dvh-15rem)] min-h-[480px]' : 'h-full')}>
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className={cn('h-2 w-2 rounded-full', orbActive ? 'animate-pulse bg-cyan-400' : 'bg-emerald-400')} />
          <div>
            <div className="text-sm font-bold leading-none">{name}</div>
            <div className="mt-1 font-mono text-[10px] text-white/40">{state}{provider ? ` · ${provider === 'anthropic' ? 'Claude' : provider === 'template' ? 'no AI key' : provider}` : ''}</div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button className="btn-ghost btn-sm !px-2.5 font-mono" onClick={() => { const n = lang === 'ar-EG' ? 'en-US' : 'ar-EG'; setLang(n); try { localStorage.setItem('seifo.lang', n); } catch { /* ignore */ } }} title="Voice language">{lang === 'ar-EG' ? 'AR' : 'EN'}</button>
          <button className={cn('btn-ghost btn-sm !px-2.5', handsFree && '!border-blue-500/50 !bg-blue-500/15 text-blue-300')} onClick={() => setHandsFree((v) => !v)} title="Hands-free: keeps listening after each answer"><Repeat className="h-3.5 w-3.5" /></button>
          <button className="btn-ghost btn-sm !px-2.5" onClick={() => { setSpeak((v) => { try { localStorage.setItem('seifo.speak', v ? '0' : '1'); } catch { /* ignore */ } return !v; }); speechSynthesis?.cancel?.(); }} title="Speak answers">{speak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}</button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {msgs.length === 0 && (
          <div className={cn('flex flex-col items-center text-center', full ? 'pt-6' : 'pt-2')}>
            {full && <div className="mb-6">{Orb}</div>}
            <div className="eyebrow">{full ? 'Voice & chat' : 'Ask Seifo'}</div>
            <h3 className={cn('mt-2 font-black tracking-tight', full ? 'text-3xl' : 'text-xl')}>
              {lang === 'ar-EG' ? 'اتكلم معايا' : 'Talk to me'} <span className="text-gradient">like it&apos;s you.</span>
            </h3>
            <p className="mt-2 max-w-md text-sm text-muted">Run lead research, build demos, approve outreach, check numbers{full ? ', or edit your site through a preview' : ''} — by voice or text, Arabic or English.</p>
            {!voiceOk && <p className="mt-3 flex items-center gap-1.5 text-xs text-amber-300"><AlertTriangle className="h-3.5 w-3.5" /> This browser has no speech recognition — use Chrome or Edge for voice. Text works everywhere.</p>}
            <div className="mt-5 flex max-w-lg flex-wrap justify-center gap-2">
              {SUGGEST.map((s) => <button key={s} onClick={() => send(s)} className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-white/70 transition hover:border-blue-500/40 hover:text-white">{s}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div className={cn('max-w-[92%] space-y-2', m.role === 'user' && 'items-end')}>
              {m.steps?.map((s, j) => (
                <div key={j} className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2">
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <Wrench className="h-3 w-3 text-blue-400" />
                    <span className="text-white/80">{s.tool}</span>
                    {s.confirm ? <span className="ml-auto text-amber-300">needs you</span> : s.ok ? <Check className="ml-auto h-3.5 w-3.5 text-emerald-400" /> : <AlertTriangle className="ml-auto h-3.5 w-3.5 text-amber-400" />}
                  </div>
                  {s.confirm && (
                    <div className="mt-2 space-y-2">
                      <div className="text-xs font-semibold text-white/90">{s.confirm}?</div>
                      {Object.entries(s.args).filter(([k]) => k !== 'user_confirmed').map(([k, v]) => <div key={k} dir="auto" className="break-words font-mono text-[11px] text-white/50">{k}: {typeof v === 'string' ? v : JSON.stringify(v)}</div>)}
                      <div className="flex gap-2">
                        <button className="btn-primary btn-sm" disabled={busy} onClick={() => confirmStep(i, j, s)}>Confirm</button>
                        <button className="btn-ghost btn-sm" disabled={busy} onClick={() => dismissStep(i, j)}>Cancel</button>
                      </div>
                    </div>
                  )}
                  {!s.ok && <div className="mt-1 text-[11px] text-amber-200/80">{String(s.result)}</div>}
                  {links(s).map((l) => <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="mt-1.5 mr-3 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-300 hover:underline">{l.label} <ExternalLink className="h-3 w-3" /></a>)}
                </div>
              ))}
              <div dir="auto" className={cn('whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed', m.role === 'user' ? 'rounded-br-md bg-brand text-white' : 'rounded-bl-md border border-white/[0.08] bg-white/[0.035] text-white/90')}>{m.content}</div>
            </div>
          </div>
        ))}
        {interim && <div className="flex justify-end"><div dir="auto" className="max-w-[92%] rounded-2xl rounded-br-md border border-blue-500/30 bg-blue-500/10 px-4 py-2.5 text-sm italic text-blue-100">{interim}</div></div>}
        {busy && <div className="flex items-center gap-2 pl-1 text-xs text-white/40"><Loader2 className="h-3.5 w-3.5 animate-spin" /> working…</div>}
        <div ref={bottom} />
      </div>

      <form className="flex items-center gap-2 border-t border-white/[0.07] p-3" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        {!full && <button type="button" onClick={toggleMic} disabled={!voiceOk} className={cn('btn-ghost !p-2.5', listening && '!border-blue-500/60 !bg-blue-500/20 text-blue-200')} aria-label="Voice">{listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}</button>}
        <input dir="auto" value={input} onChange={(e) => setInput(e.target.value)} placeholder={lang === 'ar-EG' ? 'اكتب أو اتكلم…' : 'Type or talk…'} className="field !py-3" autoComplete="off" />
        <button className="btn-primary !p-3" disabled={busy || !input.trim()} aria-label="Send"><ArrowUp className="h-4 w-4" /></button>
      </form>
      {full && (
        <div className="px-4 pb-3 text-center text-[11px] text-white/30">
          Voice runs in your browser ({lang === 'ar-EG' ? 'Egyptian Arabic' : 'English'}). <Link href="/settings/connections" className="underline decoration-white/20 hover:text-white/60">Phone calls</Link> need a Bland key.
        </div>
      )}
    </div>
  );
}
