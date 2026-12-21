import { errMsg } from './util';

/** Work that goes on after the page has answered. */
export async function later(fn: () => Promise<unknown>) {
  const run = () => fn().catch((e) => console.error('background work failed:', errMsg(e)));
  try { (await import('next/server')).after(run); } catch { void run(); }
}
