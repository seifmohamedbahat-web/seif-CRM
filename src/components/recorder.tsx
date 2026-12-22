'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { finishRecordingAction, startRecordingAction } from '@/actions/work';
import { holdMic } from '@/lib/voice-client';
import { useToast } from './toast';

const PIECE = 4 * 60_000; // each piece is written down while the call goes on, so a closed browser loses four minutes at most
type Meeting = { id: string; title: string | null };

/** Starts the recorder that lives in the layout, so it goes on while you open other pages. */
export function RecordButton({ meeting, children = 'Record and take notes', className = 'btn-ghost btn-sm' }: { meeting?: Meeting; children?: React.ReactNode; className?: string }) {
  return <button type="button" className={className} title="Records the call and your microphone, then writes the notes. Tell the others that you record" onClick={() => window.dispatchEvent(new CustomEvent('seifo:record', { detail: meeting ?? null }))}>{children}</button>;
}

export function Recorder() {
  const toast = useToast(), router = useRouter();
  const [on, setOn] = useState<{ title: string; since: number } | null>(null), [busy, setBusy] = useState(false), [now, setNow] = useState(0);
  const stop = useRef<(() => void) | null>(null);

  const begin = useCallback(async (m: Meeting | null) => {
    if (stop.current) return toast('A recording is already running', false);
    if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') return toast('Recording works in Chrome or Edge on a computer', false);
    let screen: MediaStream;
    try { screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 1, width: 320 }, audio: true, systemAudio: 'include' } as DisplayMediaStreamOptions); } catch { return; }
    const end = (s?: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());
    if (!screen.getAudioTracks().length) { end(screen); return toast('There is no sound in what you shared. Choose the tab of the meeting, or the whole screen, and turn on “Also share audio”', false); }
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).catch(() => null);
    if (!mic) toast('Your microphone is blocked, so only the others are recorded', false);
    const r = await startRecordingAction(m?.id ?? null);
    if (!r.ok) { end(screen); end(mic); return toast(r.error, false); }
    const { id, title } = r.data!;
    const ctx = new AudioContext(), out = ctx.createMediaStreamDestination();
    void ctx.resume();
    ctx.createMediaStreamSource(new MediaStream(screen.getAudioTracks())).connect(out);
    if (mic) ctx.createMediaStreamSource(mic).connect(out);

    let part = r.data!.next, lost = 0;
    const sent: Promise<void>[] = [], type = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/mp4';
    const send = async (n: number, sound: Blob) => {
      for (let i = 0; i < 4; i++) {
        try { if ((await fetch(`/api/meetings/${id}/audio?part=${n}`, { method: 'POST', body: sound, headers: { 'content-type': type } })).ok) return; } catch { /* the internet is gone for a moment */ }
        await new Promise((ok) => setTimeout(ok, 3000 * (i + 1)));
      }
      lost++;
    };
    const listen = () => {
      const rec = new MediaRecorder(out.stream, { mimeType: type, audioBitsPerSecond: 32_000 }), heard: Blob[] = [], n = part++;
      let done = () => {};
      const over = new Promise<void>((ok) => { done = ok; });
      rec.ondataavailable = (e) => { if (e.data.size) heard.push(e.data); };
      rec.onstop = () => { sent.push(send(n, new Blob(heard, { type }))); done(); };
      rec.start();
      return { rec, over };
    };
    let cur = listen();
    const turn = setInterval(() => { const old = cur; cur = listen(); old.rec.stop(); }, PIECE); // the next one starts first, so no word is lost
    stop.current = async () => {
      stop.current = null; clearInterval(turn); setBusy(true);
      cur.rec.stop(); await cur.over; end(screen); end(mic); void ctx.close(); setOn(null); holdMic('recorder', false);
      await Promise.all(sent);
      const f = await finishRecordingAction(id);
      setBusy(false);
      toast(f.ok ? `Notes are ready${lost ? `, but ${lost} ${lost === 1 ? 'piece' : 'pieces'} of the call could not be saved` : ''}` : f.error, f.ok);
      if (f.ok) router.push(`/meetings?open=${id}`);
    };
    screen.getTracks().forEach((t) => { t.onended = () => stop.current?.(); }); // "Stop sharing", or the tab was closed
    holdMic('recorder', true); setNow(Date.now()); setOn({ title, since: Date.now() });
  }, [toast, router]);

  useEffect(() => { const f = (e: Event) => void begin((e as CustomEvent<Meeting | null>).detail); window.addEventListener('seifo:record', f); return () => window.removeEventListener('seifo:record', f); }, [begin]);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000), warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => { clearInterval(t); window.removeEventListener('beforeunload', warn); };
  }, [on]);

  if (!on && !busy) return null;
  const s = on ? Math.max(0, Math.floor((now - on.since) / 1000)) : 0;
  return (
    <div role="status" className="fixed left-1/2 top-3 z-[90] flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-xl border border-white/15 bg-[#0f0f10] py-2 pl-4 pr-2 text-sm shadow-lg">
      {on ? <><span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-red-500" /><span className="min-w-0 truncate"><bdi>{on.title}</bdi></span><span className="tabular-nums text-white/60">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span><button className="btn-primary btn-sm" onClick={() => stop.current?.()}>Stop and write notes</button></> : <span className="py-1 pr-2">Writing the notes…</span>}
    </div>
  );
}
