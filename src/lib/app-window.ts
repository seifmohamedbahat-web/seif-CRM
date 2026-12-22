// The app on the laptop: its window, and the small bar that keeps listening while the window is closed.
// scripts/desktop.mts keeps both. Another click on the icon, or the CRM itself, talks to it over a pipe with one line.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join, resolve } from 'node:path';

const PATH = /^\/(?!\/)[\w/?=&.%-]*$/;
export type Ask = { do: 'open'; path: string } | { do: 'stop' } | { do: 'bar'; on: boolean };
export function readAsk(text: string): Ask {
  const t = text.trim(), path = t.startsWith('open ') ? t.slice(5) : '';
  if (t === 'stop') return { do: 'stop' };
  if (t === 'bar on' || t === 'bar off') return { do: 'bar', on: t === 'bar on' };
  return { do: 'open', path: PATH.test(path) ? path : '/dashboard' };
}
/** The key works once. After the # it stays in the browser. */
export const addressOf = (site: string, key: string, path: string) => `${site}/window.html#${key}|${path}`;
export const pipeOf = (port: number | string) => `\\\\.\\pipe\\seifo-crm-${port}`;

const mark = (dir: string) => join(dir, 'listen-only-while-open');
/** On from the start: the owner asked for a voice that is always there. */
export const alwaysOn = (dir = resolve('.data')) => !existsSync(mark(dir));
export function setAlways(on: boolean, dir = resolve('.data')) { if (on) return rmSync(mark(dir), { force: true }); mkdirSync(dir, { recursive: true }); writeFileSync(mark(dir), ''); }

/** Asks the running app. False when the CRM was not started with the icon. */
export const askApp = (text: string, port: number | string = process.env.PORT || 3000) => new Promise<boolean>((ok) => {
  const c = connect(pipeOf(port)); let t = '';
  c.on('connect', () => c.write(`${text}\n`)).on('data', (d) => { t += d; }).on('error', () => ok(false)).on('close', () => ok(t === 'ok'));
  setTimeout(() => { c.destroy(); ok(false); }, 3000).unref?.();
});
