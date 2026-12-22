// The live voice in the browser: the microphone, the loudspeaker and the line to Google. Only client components use this.
import { conversation, opening, PASS_MINUTES, type Answer, type Asked, type FromGoogle } from './live-talk';
import { CLICK, openMic } from './voice-client';

type Pass = { token: string; model: string };
const post = async <T,>(at: string, o: object, ms: number): Promise<T> => {
  const r = await fetch(`/api/voice/${at}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o), signal: AbortSignal.timeout(ms) }), j = await r.json().catch(() => ({})) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? 'The live voice is not available');
  return j;
};

let ready: { pass: Pass; until: number } | null = null, making: Promise<Pass> | null = null, hung: { failed?: string; why?: string } = {};
/** Keeps a pass ready. Making one takes a second or more, so it is done before anybody calls Seifo. */
export function prepareLine(): Promise<Pass> {
  if (ready && ready.until > Date.now()) return Promise.resolve(ready.pass);
  return (making ??= post<Pass>('live', hung, 15_000).then((pass) => { hung = {}; ready = { pass, until: Date.now() + PASS_MINUTES * 60_000 }; return pass; }).finally(() => { making = null; }));
}
/** The CRM may be open in more than one browser. True for the one that answers; without an answer it is better to speak twice than never. */
export const claimVoice = () => post<{ mine: boolean }>('live', { claim: true }, 1500).then((j) => j.mine, () => true);

/** Plays speech piece by piece without a gap, and stops at once when it has to. */
function speaker(ctx: AudioContext) {
  let next = 0;
  const on = new Set<AudioBufferSourceNode>();
  return {
    play(sound: string) {
      const bytes = Uint8Array.from(atob(sound), (c) => c.charCodeAt(0)), pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1), buf = ctx.createBuffer(1, pcm.length || 1, 24_000), ch = buf.getChannelData(0), s = ctx.createBufferSource();
      for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
      s.buffer = buf; s.connect(ctx.destination); s.onended = () => on.delete(s); on.add(s);
      next = Math.max(next, ctx.currentTime + 0.06); s.start(next); next += buf.duration;
    },
    hush() { on.forEach((s) => s.stop()); on.clear(); next = 0; },
    speaking: () => next > ctx.currentTime,
  };
}

const QUIET = 8000, QUIET_ASKED = 20_000, NO_ANSWER = 14_000;
export type LiveTalk = {
  signal: AbortSignal; history: { role: 'user' | 'assistant'; content: string }[]; /** The name of the page on the screen. */ page: string;
  /** The greeting from the device, while the line opens. */ hello: (signal: AbortSignal) => Promise<unknown>;
  /** What Seifo says first, once the line is open. */ first?: Promise<string | null>;
  show(o: { state?: 'hearing' | 'thinking' | 'speaking'; said?: string; answer?: string }): void;
  waiting(): string | null; yes(): Promise<string>; no(): void; turn(heard: string, said: string, steps: Asked[]): void;
};
/** One conversation. `never` = the line did not open, `cut` = it broke in the middle, `over` = it is finished. */
export async function talkLive(o: LiveTalk): Promise<{ how: 'over' | 'never' | 'cut'; why: string }> {
  const mic = await openMic(), ear = new AudioContext({ sampleRate: 16_000 }), mouth = new AudioContext({ sampleRate: 24_000 }), hello = new AbortController();
  let ws: WebSocket | undefined, how: 'over' | 'never' | 'cut' | null = null, why = '', opened = false;
  const end = (h: 'over' | 'never' | 'cut', w = '') => { how ??= h; why ||= w; };
  try {
    await Promise.race([Promise.all([ear.resume(), mouth.resume()]), new Promise((r) => setTimeout(r, 300))]);
    if (ear.state !== 'running' || mouth.state !== 'running') return { how: 'never', why: CLICK }; // before the first click the page may not make a sound
    await ear.audioWorklet.addModule('/ear.js');
    const node = new AudioWorkletNode(ear, 'seifo-ear'), out = speaker(mouth), early: Int16Array[] = [];
    let greets = true, talking = false, running = 0, asked = 0, open = false, quiet = performance.now(), leaving = false, was = '';
    const state = (s: 'hearing' | 'thinking' | 'speaking') => { if (s !== was) { was = s; o.show({ state: s }); } };
    const send = (m: object) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
    const push = (pcm: Int16Array) => {
      if (!opened) { if (early.length < 300) early.push(pcm); return; } // what is said while the line opens is not lost
      let s = ''; const b = new Uint8Array(pcm.buffer); for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
      send({ realtimeInput: { audio: { mimeType: 'audio/pcm;rate=8000', data: btoa(s) } } });
    };
    const talk = conversation({
      send, play: (s) => { asked = 0; open = false; out.play(s); }, hush: out.hush, waiting: o.waiting, no: o.no, turn: o.turn, bye: () => { leaving = true; },
      run: async (name, args) => { running++; try { return await post<Answer>('tool', { name, args }, 290_000); } finally { running--; asked = performance.now(); } },
      yes: async () => { running++; try { return await o.yes(); } finally { running--; asked = performance.now(); } },
      show: (x) => { if (x.state) state(x.state); if (x.heard !== undefined) { open = true; o.show({ said: x.heard, answer: '' }); } if (x.said !== undefined) o.show({ answer: x.said }); },
    });
    node.port.onmessage = (e: MessageEvent<{ t: 'start' | 'end' | 'sound'; pcm?: Int16Array }>) => {
      const { t, pcm } = e.data;
      if (t === 'start') { talking = true; hello.abort(); state('hearing'); }
      else if (t === 'end') { talking = false; asked = performance.now(); if (!out.speaking()) state('thinking'); }
      else if (pcm) push(pcm);
    };
    ear.createMediaStreamSource(mic).connect(node); node.connect(ear.destination); // it gives out silence, but without an exit it would not run
    const greeting = o.hello(hello.signal).catch(() => {}).finally(() => { greets = false; quiet = performance.now(); });
    const pass = await prepareLine().catch((e: Error) => { end('never', e.message); return null; });
    ready = null; // a pass works once
    if (pass && !o.signal.aborted) {
      ws = new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(pass.token)}`);
      ws.binaryType = 'arraybuffer';
      const late = setTimeout(() => { if (!opened) end('never', 'The live voice took too long'); }, 9000);
      ws.onopen = () => send({ setup: { model: `models/${pass.model}` } });
      ws.onclose = (e) => { clearTimeout(late); if (!how) hung = { failed: pass.model, why: e.reason }; end(opened ? 'cut' : 'never', e.reason); };
      ws.onmessage = (e) => {
        const m = JSON.parse(typeof e.data === 'string' ? e.data : new TextDecoder().decode(e.data as ArrayBuffer)) as FromGoogle;
        if (m.setupComplete) {
          clearTimeout(late); opened = true; send(opening(o.history, o.page)); early.splice(0).forEach(push);
          void o.first?.then((t) => { if (t) { asked = performance.now(); talk.tell(t); } });
        }
        talk.receive(m);
      };
    }
    let loud = false;
    while (!how && !o.signal.aborted) {
      await new Promise((r) => setTimeout(r, 80));
      const now = performance.now(), speaks = greets || out.speaking();
      if (speaks !== loud) { loud = speaks; node.port.postMessage({ speaking: speaks }); }
      if (speaks || talking || running || asked) quiet = now;
      if (!speaks && !talking && !running && !asked && opened) { if (leaving) break; state('hearing'); }
      if (asked && !running && !talking && !speaks && now - asked > NO_ANSWER) { asked = 0; if (open) end('cut', 'No answer came back. Say it again'); } // without words it was only a sound
      if (now - quiet > (o.waiting() ? QUIET_ASKED : QUIET)) break;
    }
    talk.end(); out.hush();
    if (how === 'never') await greeting; // the slower way goes on after it
    return { how: how ?? 'over', why };
  } finally {
    hello.abort(); ws?.close(1000); mic.getTracks().forEach((t) => t.stop()); void ear.close(); void mouth.close();
  }
}
