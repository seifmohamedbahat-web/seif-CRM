// GitHub and Vercel through the sign-ins this computer already has, after the owner presses the button in Connections.
// Nothing is saved: GitHub's sign-in is asked from Git each time, and Vercel is called through its own program.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { isLocal } from './local';

const LIMIT_MS = 30_000;

function run(cmd: string, args: string[], input: string, env: Record<string, string> = {}): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((ok) => {
    let out = '', err = '';
    const child = spawn(cmd, args, { env: { ...process.env, ...env }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const timer = setTimeout(() => child.kill(), LIMIT_MS);
    child.stdout.setEncoding('utf8').on('data', (d: string) => { out += d; });
    child.stderr.setEncoding('utf8').on('data', (d: string) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); ok({ code: 1, out: '', err: e.message }); });
    child.on('close', (code) => { clearTimeout(timer); ok({ code, out, err }); });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

let git: { token: string; at: number } | null = null;
/** The sign-in Git uses for github.com, or null. It never opens a sign-in window. */
export async function githubLogin(): Promise<string | null> {
  if (!isLocal()) return null;
  if (git && Date.now() - git.at < 10 * 60_000) return git.token;
  const r = await run('git', ['credential', 'fill'], 'protocol=https\nhost=github.com\n\n', { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '' });
  const token = r.code === 0 ? r.out.match(/^password=(.+)$/m)?.[1]?.trim() : '';
  git = token ? { token, at: Date.now() } : null;
  return token || null;
}

export function findVercel(): string | null {
  if (process.env.VERCEL_CLI_PATH) return existsSync(process.env.VERCEL_CLI_PATH) ? process.env.VERCEL_CLI_PATH : null;
  const inside = join('node_modules', 'vercel', 'dist', 'vc.js');
  const dirs = [join(process.env.APPDATA ?? homedir(), 'npm'), ...(process.env.PATH ?? '').split(delimiter).filter(Boolean).flatMap((d) => [d, join(d, '..', 'lib')])];
  return dirs.map((d) => join(d, inside)).find((p) => existsSync(p)) ?? null;
}

/** One call to the Vercel API with the sign-in of the Vercel program (`vercel login`). */
export async function vercelCli<T>(path: string, method = 'GET', body?: string): Promise<T> {
  const exe = isLocal() ? findVercel() : null;
  if (!exe) throw new Error('The Vercel program is not on this computer. Paste a VERCEL_TOKEN instead.');
  const r = await run(process.execPath, [exe, 'api', path, '--raw', '-X', method, ...(body ? ['--input', '-'] : [])], body ?? '');
  if (r.code !== 0) throw new Error(`Vercel: ${(r.err || r.out).replace(/<[^>]*>/g, '').trim().slice(0, 300) || 'no answer'}`);
  return (r.out.trim() ? JSON.parse(r.out) : {}) as T;
}
