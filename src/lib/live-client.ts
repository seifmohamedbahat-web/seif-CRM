// The live voice in the browser: the microphone, the loudspeaker and the line to Google. Only client components use this.
import { conversation, opening, PASS_MINUTES, wavOf, type Answer, type Asked, type FromGoogle } from './live-talk';
import { firstAnswer } from './race';
import { CLICK, openMic } from './voice-client';

type Pass = { token: string; model: string };
const post = async <T,>(at: string, o: object, ms: number): Promise<T> => {
  const r = await fetch(`/api/voice/${at}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o), signal: AbortSignal.timeout(ms) }), j = await r.json().catch(() => ({})) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? 'The live voice is not available');
  return j;
};

/** The answer of open_page: whoever shows pages listens for this. */
export const goThere = <T extends { result: unknown }>(a: T): T => { const to = (a.result as { open_page?: string } | null)?.open_page; if (to) window.dispatchEvent(new CustomEvent('seifo:go', { detail: to })); return a; };

let ready: { pass: Pass; until: number } | null = null, making: Promise<Pass> | null = null, hung: { failed?: string; why?: string } = {};
/** Keeps a pass ready. Making one takes a second or more, so it is done before anybody calls Seifo. */
export function prepareLine(): Promise<Pass> {
  if (ready && ready.until > Date.now()) return Promise.resolve(ready.pass);
  return (making ??= post<Pass>('live', hung, 12_000).then((pass) => { hung = {}; ready = { pass, until: Date.now() + PASS_MINUTES * 60_000 }; return pass; }).finally(() => { making = null; }));
}
/** The voice was changed: the pass that is kept ready still has the old one. */
export const forgetLine = () => { ready = null; };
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

const QUIET = 8000, QUIET_ASKED = 20_000, NO_ANSWER = 14_000, OPENS = 9000, REDIAL = 2500;
const read = (e: MessageEvent) => JSON.parse(typeof e.data === 'string' ? e.data : new TextDecoder().decode(e.data as ArrayBuffer)) as FromGoogle;
/** Opens the line. When the first call does not get through quickly, a second one is made; the one that is there first is used. */
async function dial(pass: Pass): Promise<WebSocket> {
  const calls: WebSocket[] = [], call = () => new Promise<WebSocket>((ok, no) => {
    const ws = new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(pass.token)}`);
    calls.push(ws); ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(JSON.stringify({ setup: { model: `models/${pass.model}` } }));
    ws.onmessage = (e) => { if (read(e).setupComplete) ok(ws); };
    ws.onclose = (e) => no(new Error(e.reason || 'The live voice hung up'));
  });
  const one = await firstAnswer([call, call], REDIAL).catch((e) => { hung = { failed: pass.model, why: (e as Error).message }; throw e; });
  calls.forEach((c) => { if (c !== one) { c.onclose = null; c.close(1000); } });
  return one;
}
export type LiveTalk = {
  signal: AbortSignal; history: { role: 'user' | 'assistant'; content: string }[]; /** The name of the page on the screen. */ page: string;
  /** The greeting from the device, while the line opens. */ hello: (signal: AbortSignal) => Promise<unknown>;
  /** What Seifo says first, once the line is open. */ first?: Promise<string | null>;
  show(o: { state?: 'hearing' | 'thinking' | 'speaking'; said?: string; answer?: string }): void;
  /** Nothing was read in the conversation so far, see after-yes.ts. */ clean(): boolean;
  waiting(): string | null; yes(): Promise<string>; no(): void; turn(heard: string, said: string, steps: Asked[]): void;
};
/** One conversation. `never` = the line did not open, `cut` = it broke in the middle, `over` = it is finished. `early` is what was said while the line did not open. */
export async function talkLive(o: LiveTalk): Promise<{ how: 'over' | 'never' | 'cut'; why: string; early?: Uint8Array<ArrayBuffer> }> {
  const mic = await openMic(), ear = new AudioContext({ sampleRate: 16_000 }), mouth = new AudioContext({ sampleRate: 24_000 }), hello = new AbortController();
  let ws: WebSocket | undefined, how: 'over' | 'never' | 'cut' | null = null, why = '', opened = false, gone = false;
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
    /** The microphone is quiet now. Without this message Google can wait for more sound and never answer. */
    const pause = () => send({ realtimeInput: { audioStreamEnd: true } });
    const talk = conversation({
      send, play: (s) => { asked = 0; open = false; out.play(s); }, hush: out.hush, waiting: o.waiting, no: o.no, turn: o.turn, bye: () => { leaving = true; },
      run: async (name, args, straight) => { running++; try { return await post<Answer>('tool', { name, args, straight: straight && o.clean() }, 290_000).then(goThere); } finally { running--; asked = performance.now(); } },
      yes: async () => { running++; try { return await o.yes(); } finally { running--; asked = performance.now(); } },
      show: (x) => { if (x.state) state(x.state); if (x.heard !== undefined) { open = true; o.show({ said: x.heard, answer: '' }); } if (x.said !== undefined) o.show({ answer: x.said }); },
    });
    node.port.onmessage = (e: MessageEvent<{ t: 'start' | 'end' | 'sound'; pcm?: Int16Array }>) => {
      const { t, pcm } = e.data;
      if (t === 'start') { talking = true; hello.abort(); state('hearing'); }
      else if (t === 'end') { talking = false; asked = performance.now(); pause(); if (!out.speaking()) state('thinking'); }
      else if (pcm) push(pcm);
    };
    ear.createMediaStreamSource(mic).connect(node); node.connect(ear.destination); // it gives out silence, but without an exit it would not run
    const facts = post<{ now: string }>('live', { now: true }, 5000).then((j) => j.now, () => ''); // asked while Seifo greets, so it costs no time
    const greeting = o.hello(hello.signal).catch(() => {}).finally(() => { greets = false; quiet = performance.now(); });
    const late = setTimeout(() => { if (!opened) end('never', 'The live voice took too long'); }, OPENS);
    void (async () => {
      const pass = await prepareLine();
      ready = null; // a pass is for one conversation
      const line = await dial(pass);
      if (gone || how) { line.close(1000); return; } // nobody waits for it any more
      ws = line; clearTimeout(late);
      ws.onclose = (e) => { if (!how) hung = { failed: pass.model, why: e.reason }; end('cut', e.reason); };
      ws.onmessage = (e) => talk.receive(read(e));
      send(opening(o.history, o.page, new Date(), await Promise.race([facts, new Promise<string>((r) => setTimeout(r, 500, ''))]))); opened = true; if (early.length) { early.splice(0).forEach(push); if (!talking) pause(); }
      void o.first?.then((t) => { if (t) { asked = performance.now(); talk.tell(t); } });
    })().catch((e: Error) => end('never', e.message));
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
    if (how === 'never') {
      await greeting; // the slower way goes on after it, with what was said in the meantime
      for (let i = 0; i < 150 && talking && !o.signal.aborted; i++) await new Promise((r) => setTimeout(r, 100));
      if (early.length > 3) return { how, why, early: wavOf(early, 8000) };
    }
    return { how: how ?? 'over', why };
  } finally {
    gone = true; hello.abort(); ws?.close(1000); mic.getTracks().forEach((t) => t.stop()); void ear.close(); void mouth.close();
  }
}
