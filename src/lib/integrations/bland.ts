import { env } from '../env';
import { jfetch } from './http';

const calls = <T>(path = '', body?: unknown) => jfetch<T>(`https://api.bland.ai/v1/calls${path}`, {
  method: body ? 'POST' : 'GET', headers: { authorization: env('BLAND_API_KEY'), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
});

/** Outbound phone call to the owner (Seifo calls you). Pay-per-minute; opt-in only. */
export const callOwner = (phone: string, task: string, firstSentence: string) =>
  calls<{ call_id?: string; status?: string }>('', { phone_number: phone, task, first_sentence: firstSentence, wait_for_greeting: true, language: 'ar', max_duration: 5 });

/** Reads the last calls, which proves the key without calling anyone. */
export async function recentCalls(): Promise<number> {
  const j = await calls<{ total_count?: number; calls?: unknown[] }>('?limit=1');
  return j.total_count ?? j.calls?.length ?? 0;
}
