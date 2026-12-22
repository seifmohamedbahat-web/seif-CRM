import { jfetch } from './http';
import { callTool } from './mcp';
import { access, SERVICES } from './signin';

/** Outbound phone call to the owner (Seifo calls you). Pay-per-minute; opt-in only. */
export async function callOwner(phone: string, task: string, firstSentence: string) {
  const a = await access('bland');
  const call = { phone_number: phone, task, first_sentence: firstSentence, wait_for_greeting: true, language: 'ar', max_duration: 5 };
  if (a.token) return callTool<{ call_id?: string; status?: string }>(SERVICES.bland.mcp, a.token, 'send_call', call);
  return jfetch<{ call_id?: string; status?: string }>('https://api.bland.ai/v1/calls', { method: 'POST', headers: { authorization: a.key!, 'content-type': 'application/json' }, body: JSON.stringify(call) });
}

/** Reads the last calls, which proves the connection without calling anyone. */
export async function recentCalls(): Promise<number> {
  const a = await access('bland');
  const j = a.token
    ? await callTool<{ total_count?: number; calls?: unknown[] }>(SERVICES.bland.mcp, a.token, 'list_calls', { limit: 1 })
    : await jfetch<{ total_count?: number; calls?: unknown[] }>('https://api.bland.ai/v1/calls?limit=1', { headers: { authorization: a.key! } });
  return j.total_count ?? j.calls?.length ?? 0;
}
