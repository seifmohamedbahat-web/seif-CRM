'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUp, ExternalLink, Loader2, Volume2, VolumeX, Check, AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/util';
import { sayOut } from '@/lib/voice-client';
import { askSeifo, confirmStep, dismissStep, useThinking, useThread, type Step } from './seifo-thread';

const SUGGEST = [
  'إيه الأخبار؟',
  'Give me an overview of the pipeline',
  'What is waiting for my approval?',
  'مين العملاء اللي لسه عليهم فلوس؟',
  'افتح كروم',
];

function links(step: Step): { href: string; label: string }[] {
  const r = step.result as Record<string, unknown> | null;
  if (!r || typeof r !== 'object') return [];
  const out: { href: string; label: string }[] = [];
  if (typeof r.url === 'string' && /^https?:/.test(r.url)) out.push({ href: r.url, label: 'Open demo' });
  return out;
}

export function SeifoConsole({ mode = 'dock', name = 'Seifo', ready = true }: { mode?: 'dock' | 'page'; name?: string; ready?: boolean }) {
  const msgs = useThread(), busy = useThinking();
  const [input, setInput] = useState(''), [speak, setSpeak] = useState(false), [speaking, setSpeaking] = useState(false), [voiceNote, setVoiceNote] = useState('');
  const bottom = useRef<HTMLDivElement>(null), voice = useRef<AbortController | null>(null);
  useEffect(() => { try { setSpeak(localStorage.getItem('seifo.aloud') === '1'); } catch { /* storage may be blocked */ } return () => voice.current?.abort(); }, []);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [msgs, busy]);
  const hush = () => { voice.current?.abort(); voice.current = null; setSpeaking(false); };
  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    hush(); setInput('');
    const a = await askSeifo(text, false);
    if (!a || !speak) return;
    const c = new AbortController(); voice.current = c; setSpeaking(true);
    setVoiceNote(await sayOut(a.content, c.signal)); if (voice.current === c) setSpeaking(false);
  };
  const full = mode === 'page', state = busy ? 'Thinking…' : speaking ? 'Speaking…' : 'Ready', active = busy || speaking;
  const talk = <button type="button" className="btn-ghost" onClick={() => { hush(); window.dispatchEvent(new Event('seifo:talk')); }}>Talk</button>;

  return (
    <div className={cn('flex min-h-0 flex-col', full ? 'h-[calc(100dvh-15rem)] min-h-[480px]' : 'h-full')}>
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className={cn('h-2 w-2 rounded-full', active ? 'bg-amber-400' : 'bg-emerald-400')} />
          <div>
            <div className="text-sm font-semibold leading-none">{name}</div>
            <div className="mt-1 text-xs text-white/60">{state}{ready ? '' : ', no AI key'}</div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button className="btn-ghost btn-sm !px-2.5" aria-pressed={speak} onClick={() => { setSpeak(!speak); try { localStorage.setItem('seifo.aloud', speak ? '0' : '1'); } catch { /* ignore */ } hush(); }} title="Read the answers to typed questions out loud. When you talk, Seifo always answers out loud">{speak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}</button>
        </div>
      </div>

      {voiceNote && <p role="status" className="border-b border-white/[0.07] px-4 py-2 text-xs text-amber-200">{voiceNote}</p>}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {msgs.length === 0 && (
          <div className={cn('flex flex-col items-center text-center', full ? 'pt-6' : 'pt-2')}>
            <h3 className="text-lg font-semibold">محتاج إيه؟</h3>
            <p className="mt-2 max-w-md text-sm text-muted">Leads, demos, outreach, numbers, your calendar, or something on this computer. By voice or text, Arabic or English.</p>
            <div className="mt-5 flex max-w-lg flex-wrap justify-center gap-2">
              {SUGGEST.map((s) => <button key={s} onClick={() => void send(s)} className="rounded-lg border border-white/15 px-3 py-2 text-left text-xs text-white/75 transition-colors hover:text-white">{s}</button>)}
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
                        <button className="btn-primary btn-sm" disabled={busy} onClick={() => void confirmStep(i, j)}>Confirm</button>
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
        {busy && <div className="flex items-center gap-2 pl-1 text-xs text-white/60"><Loader2 className="h-3.5 w-3.5 animate-spin" /> working…</div>}
        <div ref={bottom} />
      </div>

      <form className="flex items-center gap-2 border-t border-white/[0.07] p-3" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
        {talk}
        <input dir="auto" value={input} onChange={(e) => setInput(e.target.value)} placeholder="اكتب أو اتكلم… Type or talk…" className="field !py-3" autoComplete="off" />
        <button className="btn-primary !p-3" disabled={busy || !input.trim()} aria-label="Send"><ArrowUp className="h-4 w-4" /></button>
      </form>
      {full && (
        <div className="px-4 pb-3 text-center text-xs text-white/60">
          Say “Hey Seif” / «هي سيف» on any page and Seifo answers out loud, in the language you speak. “Hey Seif, wake up” reads your news. The voice and computer control are in <Link href="/settings/ai" className="underline decoration-white/20 hover:text-white">AI and voice</Link>.
        </div>
      )}
    </div>
  );
}
