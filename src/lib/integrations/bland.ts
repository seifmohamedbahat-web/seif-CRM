import { env } from '../env';
import { jfetch } from './http';

/** Outbound phone call to the owner (Seifo calls you). Pay-per-minute; opt-in only. */
export async function callOwner(phone: string, task: string, firstSentence: string) {
  if (!env('BLAND_API_KEY')) throw new Error('BLAND_API_KEY is not set');
  return jfetch<{ call_id?: string; status?: string }>('https://api.bland.ai/v1/calls', {
    method: 'POST',
    headers: { authorization: env('BLAND_API_KEY'), 'content-type': 'application/json' },
    body: JSON.stringify({ phone_number: phone, task, first_sentence: firstSentence, wait_for_greeting: true, language: 'ar', max_duration: 5 }),
  });
}
