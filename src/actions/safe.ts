import { forget } from '@/lib/db';
import { errMsg } from '@/lib/util';

export type R<T = unknown> = { ok: true; data?: T; message?: string } | { ok: false; error: string };
export async function safe<T>(fn: () => Promise<T | void>, message?: string): Promise<R<T>> {
  try {
    const data = await fn().finally(forget);
    return { ok: true, data: (data ?? undefined) as T, message };
  } catch (e) {
    // Next's redirect() throws a special error that must propagate.
    if (e instanceof Error && (e as { digest?: string }).digest?.startsWith('NEXT_REDIRECT')) throw e;
    return { ok: false, error: errMsg(e) };
  }
}
