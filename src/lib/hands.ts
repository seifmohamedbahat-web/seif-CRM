// The eyes and hands of Seifo on the owner's laptop. A small Windows helper (scripts/computer.ps1) does the looking, clicking and typing.
// It knows a fixed list of things. It starts when it is first needed and ends after five quiet minutes.
import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';

export type Win = { id: number; title: string; app: string; small: boolean };
/** Something that can be pressed or filled in, with its middle in pixels. `secret` = a password box. `noText` = letters would go nowhere, said only of what has the focus. */
export type Ctl = { type: string; name: string; x: number; y: number; secret: boolean; noText?: boolean };
export type Facts = { battery: number | null; charging: boolean; diskFreeGb: number; diskGb: number; memoryFreeGb: number; memoryGb: number; onSince: string; network: string | null };
type Point = { X: number; Y: number };
type Does = {
  ready: unknown; front: Win; windows: Win[]; show: { done: boolean }; shot: { jpeg: string; w: number; h: number }; controls: Ctl[]; focus: Ctl; at: Ctl; cursor: Point; click: Point;
  scroll: unknown; keys: unknown; type: unknown; say: unknown; brightness: { brightness: number }; facts: Facts; clip: { text?: string }; trash: { trashed: string }; /** Cuts and places the small bar on the desktop. */ bar: { done: boolean }; /** Follows the mouse while its button is down, and says where the bar is then. */ bar_move: { x: number | null; y?: number };
};
export type Hands = <K extends keyof Does>(what: K, args?: Record<string, unknown>, limitMs?: number) => Promise<Does[K]>;

type Helper = { p: ChildProcess; n: number; wait: Map<number, { ok: (v: never) => void; no: (e: Error) => void }>; quiet?: ReturnType<typeof setTimeout> };
/** Pages and actions are built apart, so the one helper is kept where all of them find it. */
const shared = globalThis as unknown as { seifoHands?: Helper; seifoPlay?: Hands | null };
/** The tests play the computer themselves. */
export const playComputer = (f: Hands | null) => { shared.seifoPlay = f; };

function helper(): Helper {
  if (shared.seifoHands) return shared.seifoHands;
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(process.cwd(), 'scripts', 'computer.ps1')], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const h: Helper = { p, n: 0, wait: new Map() };
  let text = '';
  p.stdout!.setEncoding('utf8').on('data', (d: string) => {
    text += d;
    for (let i; (i = text.indexOf('\n')) >= 0; text = text.slice(i + 1)) {
      let m: { id: number; ok: boolean; is?: unknown; why?: string }; try { m = JSON.parse(text.slice(0, i)); } catch { continue; }
      const w = h.wait.get(m.id); h.wait.delete(m.id);
      if (m.ok) w?.ok(m.is as never); else w?.no(new Error(m.why || 'Windows refused it'));
    }
  });
  const gone = () => { if (shared.seifoHands === h) shared.seifoHands = undefined; clearTimeout(h.quiet); for (const w of h.wait.values()) w.no(new Error('The helper on this computer stopped. An antivirus may have closed it.')); h.wait.clear(); };
  p.once('error', gone); p.once('exit', gone); p.stdin!.on('error', () => {});
  return (shared.seifoHands = h);
}

export const hands: Hands = (what, args = {}, limitMs = 15_000) => {
  if (shared.seifoPlay) return shared.seifoPlay(what, args, limitMs);
  const h = helper(), id_ = ++h.n;
  clearTimeout(h.quiet); h.quiet = setTimeout(() => h.p.stdin?.end(), 300_000); h.quiet.unref?.();
  return new Promise((ok, no) => {
    const late = setTimeout(() => { h.wait.delete(id_); no(new Error('The computer did not answer in time')); }, limitMs + (id_ === 1 ? 10_000 : 0)); // the first time it has to start
    h.wait.set(id_, { ok: (v) => { clearTimeout(late); ok(v); }, no: (e) => { clearTimeout(late); no(e); } });
    h.p.stdin!.write(`${JSON.stringify({ ...args, do: what, id_ })}\n`);
  });
};
