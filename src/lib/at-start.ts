import net from 'node:net';
import { warmUp } from './db';
import { steady } from './net';

export async function atStart() {
  // Node gives an address a quarter of a second to answer. From Egypt a first answer often takes longer, and then every address counted as dead.
  net.setDefaultAutoSelectFamilyAttemptTimeout(2500);
  globalThis.fetch = steady(globalThis.fetch);
  if (!process.env.VERCEL && process.env.DATABASE_URL) void warmUp();
}
