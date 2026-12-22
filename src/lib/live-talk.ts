// The live conversation, step by step: what Google sends and what the page does with it. No browser parts in here, so the tests can play both sides.
import { TZ } from './util';
import { isBye, saidNo, saidYes, unclearYes } from './wake';

/** How long a pass is kept ready on the page. Google lets it open a line for 30 minutes. */
export const PASS_MINUTES = 25;

export type Answer = { ok: boolean; result: unknown; /** What waits for a yes. */ waiting?: string };
export type Asked = { tool: string; args: Record<string, unknown>; ok: boolean; result: unknown; confirm?: string };
type Call = { id: string; name: string; args?: Record<string, unknown> };
export type FromGoogle = {
  setupComplete?: object; toolCall?: { functionCalls?: Call[] }; toolCallCancellation?: { ids?: string[] };
  serverContent?: { inputTranscription?: { text?: string }; outputTranscription?: { text?: string }; modelTurn?: { parts?: { inlineData?: { data?: string } }[] }; interrupted?: boolean; turnComplete?: boolean };
};
/** What the page does for the conversation. */
export interface Hands {
  send(o: object): void;
  /** A piece of speech, base64, 24,000 samples a second. */
  play(sound: string): void;
  hush(): void;
  run(tool: string, args: Record<string, unknown>): Promise<Answer>;
  /** The tool that waits for a yes, if there is one. */
  waiting(): string | null;
  /** Runs what waits, and says how it went. */
  yes(): Promise<string>;
  no(): void;
  /** One question with its answer is complete. */
  turn(heard: string, said: string, steps: Asked[]): void;
  show(o: { heard?: string; said?: string; state?: 'thinking' | 'speaking' }): void;
  bye(): void;
}

const note = (text: string) => ({ role: 'user', parts: [{ text: `[CRM] ${text}` }] });
/** The first message on a new line: the end of the conversation so far, the time, and what is on the screen. It does not make Seifo speak. */
export function opening(history: { role: 'user' | 'assistant'; content: string }[], page: string, now = new Date()) {
  const last = history.filter((m) => m.content).slice(-10), from = last.findIndex((m) => m.role === 'user');
  const time = now.toLocaleString('en-GB', { timeZone: TZ, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return { clientContent: { turns: [...(from < 0 ? [] : last.slice(from)).map((m) => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.content.slice(0, 500) }] })), note(`It is ${time} in Cairo. The page on the screen is ${page}.`)], turnComplete: true } };
}

export function conversation(h: Hands, patience = 600) {
  let heard = '', sentence = '', said = '', steps: Asked[] = [], settled = true, leaving = false, timer: ReturnType<typeof setTimeout> | undefined;
  /** What just got its yes. The model may not start it a second time. */
  let given: string | null = null;
  /** After a yes the voice is silent until the CRM is done, so it cannot say "it is booked" before it is. `rest` = only what is left of its own sentence is still left out. */
  let mute: '' | 'run' | 'rest' = '', talks = false;
  const off = new Set<string>();
  const tell = (text: string) => h.send({ clientContent: { turns: [note(text)], turnComplete: true } });
  const flush = () => { if (!said) return; h.turn(heard.trim(), said.trim(), steps); heard = said = ''; steps = []; };
  /** The sentence is over. A yes, a no and a goodbye are understood here, not by the model. */
  function settle() {
    clearTimeout(timer);
    if (settled) return;
    settled = true;
    const waits = h.waiting();
    if (waits && saidYes(sentence)) {
      given = waits; mute = 'run'; h.show({ state: 'thinking' });
      void h.yes().catch((e: unknown) => (e instanceof Error ? e.message : 'It did not work')).then((r) => { tell(`The yes arrived. ${r}`); mute = talks ? 'rest' : ''; });
      return;
    }
    if (waits && saidNo(sentence)) h.no();
    else if (waits && unclearYes(sentence)) tell('That was a yes with something else in it, so nothing was done yet. Change what was asked, and ask again for a plain yes.');
    if (isBye(sentence)) { leaving = true; timer = setTimeout(() => h.bye(), patience * 4); }
  }
  async function call(f: Call) {
    const args = f.args ?? {}, again = given === f.name;
    let a: Answer;
    if (again) a = { ok: true, result: 'The CRM is doing it already. Its message with the outcome follows.' };
    else try { a = await h.run(f.name, args); } catch (e) { a = { ok: false, result: e instanceof Error ? e.message : 'It did not work' }; }
    if (off.has(f.id)) return;
    if (!again) steps.push({ tool: f.name, args, ok: a.ok, result: a.result, ...(a.waiting && { confirm: a.waiting }) });
    h.send({ toolResponse: { functionResponses: [{ id: f.id, name: f.name, response: { ok: a.ok, result: a.result } }] } });
  }
  function receive(m: FromGoogle) {
    const c = m.serverContent;
    if (c?.interrupted) { h.hush(); flush(); }
    if (c?.interrupted || c?.turnComplete) { talks = false; if (mute === 'rest') mute = ''; }
    if (c?.inputTranscription?.text) {
      if (settled) { settled = false; sentence = ''; given = null; leaving = false; }
      sentence += c.inputTranscription.text; heard += c.inputTranscription.text; h.show({ heard: heard.trim() });
      clearTimeout(timer); timer = setTimeout(settle, patience);
    }
    const sound = (c?.modelTurn?.parts ?? []).flatMap((p) => p.inlineData?.data ?? []);
    if (sound.length || c?.outputTranscription?.text) { settle(); talks = true; }
    if (c?.outputTranscription?.text && !mute) { said += c.outputTranscription.text; h.show({ said: said.trim() }); }
    if (sound.length && !mute) { h.show({ state: 'speaking' }); sound.forEach(h.play); }
    if (m.toolCall?.functionCalls?.length) { settle(); h.show({ state: 'thinking' }); m.toolCall.functionCalls.forEach((f) => void call(f)); }
    m.toolCallCancellation?.ids?.forEach((id) => off.add(id));
    if (c?.turnComplete && said) { flush(); if (leaving) { clearTimeout(timer); h.bye(); } } // without words it was only the end of a tool call
  }
  return { receive, tell, end: () => { clearTimeout(timer); flush(); } };
}
