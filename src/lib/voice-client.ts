// The ears and the mouth of Seifo in the browser. Only client components use this.
import { helloFile, type Lang } from './hello';
import { spokenParts } from './spoken';

// ───── Who has the microphone. The "Hey Seif" listener lets go of it while somebody else needs it. ─────
const holders = new Set<string>();
export const holdMic = (who: string, on: boolean) => { if (on === holders.has(who)) return; if (on) holders.add(who); else holders.delete(who); window.dispatchEvent(new Event('seifo:mic')); };
export const micHeld = () => holders.size > 0;

// ───── Speaking ─────
const kept = new Map<string, Blob>();
/** Speech for one piece. Sentences that come back every day are kept on the device, so they start at once and cost no credits. */
async function clip(text: string, keep: boolean, signal: AbortSignal): Promise<Blob | null> {
  const have = kept.get(text);
  if (have) return have;
  const box = keep && 'caches' in window ? await caches.open('seifo-voice').catch(() => null) : null, at = `/voice/${encodeURIComponent(text)}`;
  const old = await box?.match(at);
  const r = old ?? await fetch('/api/voice', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal }).catch(() => null);
  if (r?.status !== 200) return null;
  const b = new Blob([await r.arrayBuffer()], { type: r.headers.get('x-sound') ?? r.headers.get('content-type') ?? '' });
  if (keep) { kept.set(text, b); if (!old) void box?.put(at, new Response(b, { headers: { 'content-type': b.type } })).catch(() => {}); }
  return b;
}
const play = (b: Blob, signal: AbortSignal) => new Promise<void>((ok, no) => {
  const src = URL.createObjectURL(b), a = new Audio(src), end = () => { URL.revokeObjectURL(src); a.pause(); ok(); };
  a.onended = end; a.onerror = end; signal.addEventListener('abort', end, { once: true });
  a.play().catch(no);
});
const greetings = new Map<string, Promise<Record<Lang, string[]> | null>>();
/** The recorded greetings of a voice. They stay in memory once they were asked for. */
export function loadHello(voice: string) {
  let g = greetings.get(voice);
  if (!g) { g = fetch(helloFile(voice)).then((r) => (r.ok ? r.json() : null)).catch(() => null); greetings.set(voice, g); void g.then((x) => { if (!x) greetings.delete(voice); }); }
  return g;
}
/** Plays one. The answer is empty, or why it could not be heard, or null when there is no such recording. */
export async function playHello(voice: string, lang: Lang, n: number, signal: AbortSignal): Promise<string | null> {
  const sound = (await loadHello(voice))?.[lang]?.[n];
  if (!sound || signal.aborted) return sound ? '' : null;
  try { await play(new Blob([Uint8Array.from(atob(sound), (c) => c.charCodeAt(0))], { type: 'audio/mpeg' }), signal); return ''; } catch (e) { return (e as Error).name === 'NotAllowedError' ? CLICK : null; }
}
/** The best voice of the browser for a language. Edge has natural Egyptian voices; the list loads a moment after the page. */
async function browserVoice(lang: string) {
  for (let i = 0; i < 10 && !speechSynthesis.getVoices().length; i++) await new Promise((r) => setTimeout(r, 100));
  const score = (v: SpeechSynthesisVoice) => (v.lang.replace('_', '-') === lang ? 2 : 0) + (/natural|google/i.test(v.name) ? 1 : 0) + (/شاكر|shakir|andrew/i.test(v.name) ? 0.5 : 0);
  return speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2))).sort((a, b) => score(b) - score(a))[0];
}
async function browserSay(text: string, signal: AbortSignal): Promise<string> {
  const lang = /[؀-ۿ]/.test(text) ? 'ar-EG' : 'en-US', v = typeof speechSynthesis === 'undefined' ? undefined : await browserVoice(lang);
  if (!v) return lang === 'ar-EG' ? 'This browser has no Arabic voice. Open the CRM in Edge, or connect ElevenLabs' : 'This browser has no voice';
  return new Promise((ok) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang; u.voice = v; u.onend = () => ok(''); u.onerror = (e) => ok(e.error === 'not-allowed' ? CLICK : '');
    signal.addEventListener('abort', () => { speechSynthesis.cancel(); ok(''); }, { once: true });
    speechSynthesis.speak(u);
  });
}
export const CLICK = 'Click once anywhere on the page, then the browser lets Seifo speak';
/** Says it out loud and comes back when it is over. The answer is empty, or why it could not be heard. */
export async function sayOut(text: string, signal: AbortSignal, keep = false): Promise<string> {
  const parts = spokenParts(text), sounds: (Promise<Blob | null> | undefined)[] = [];
  const get = (i: number) => (i < parts.length ? (sounds[i] ??= clip(parts[i], keep, signal)) : undefined);
  for (let i = 0; i < parts.length && !signal.aborted; i++) {
    const now = get(i)!; void get(i + 1); // the next piece is made while this one is heard
    const b = await now;
    if (signal.aborted) break;
    if (!b) return browserSay(parts.slice(i).join(' '), signal);
    try { await play(b, signal); } catch (e) { return (e as Error).name === 'NotAllowedError' ? CLICK : browserSay(parts.slice(i).join(' '), signal); }
  }
  return '';
}

// ───── Listening ─────
export class NoMic extends Error {}
export async function openMic(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new NoMic('This browser cannot use the microphone. Use Chrome or Edge');
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).catch(() => { throw new NoMic('The microphone is blocked. Allow it with the icon next to the address of this page'); });
}
/** Records one sentence: it starts when somebody speaks and ends at a silence. Null when nobody spoke. */
async function record(signal: AbortSignal, wait: number, most: number): Promise<Blob | null> {
  if (typeof MediaRecorder === 'undefined') throw new NoMic('This browser cannot use the microphone. Use Chrome or Edge');
  const mic = await openMic();
  const ctx = new AudioContext(), ear = ctx.createAnalyser(), type = ['audio/webm;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
  try {
    ear.fftSize = 1024; ctx.createMediaStreamSource(mic).connect(ear);
    await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 300))]);
    const deaf = ctx.state !== 'running'; // before the first click the page may record but not measure
    const rec = new MediaRecorder(mic, { mimeType: type, audioBitsPerSecond: 32_000 }), heard: Blob[] = [], over = new Promise<void>((r) => { rec.onstop = () => r(); });
    rec.ondataavailable = (e) => { if (e.data.size) heard.push(e.data); };
    rec.start();
    const buf = new Float32Array(ear.fftSize), began = performance.now();
    let floor = 0.004, loudFor = 0, spoke = false, last = 0;
    while (!signal.aborted) {
      await new Promise((r) => setTimeout(r, 40));
      const now = performance.now(), t = now - began;
      if (deaf) { if (t > 6000) { spoke = true; break; } continue; }
      ear.getFloatTimeDomainData(buf);
      const level = Math.sqrt(buf.reduce((n, x) => n + x * x, 0) / buf.length), loud = level > Math.max(0.01, floor * 3);
      if (loud) { loudFor += 40; last = now; if (loudFor >= 160) spoke = true; } else { floor = floor * 0.95 + level * 0.05; if (!spoke) loudFor = Math.max(0, loudFor - 20); }
      if ((!spoke && t > wait) || (spoke && now - last > 1100) || t > most) break;
    }
    rec.stop(); await over;
    return spoke && !signal.aborted ? new Blob(heard, { type: type ?? heard[0]?.type }) : null;
  } finally { mic.getTracks().forEach((t) => t.stop()); void ctx.close(); }
}
/** The next sentence as text, in whatever language it was. Empty = nobody spoke. */
export async function hearOnce(signal: AbortSignal, onHeard?: () => void, wait = 7000): Promise<string> {
  const sound = await record(signal, wait, 45_000);
  if (!sound) return '';
  onHeard?.();
  return writeDown(sound, signal);
}
/** A recording as text. */
export async function writeDown(sound: Blob, signal: AbortSignal): Promise<string> {
  const r = await fetch('/api/voice/hear', { method: 'POST', body: sound, headers: { 'content-type': sound.type || 'audio/webm' }, signal }), j = await r.json().catch(() => ({})) as { text?: string; error?: string };
  if (!r.ok) throw new Error(j.error ?? 'I could not hear that');
  return (j.text ?? '').trim();
}
