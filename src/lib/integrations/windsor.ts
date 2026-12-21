import { env } from '../env';
import { jfetch } from './http';

/** Windsor.ai REST: pulls TikTok / other organic stats you've connected in Windsor. Fields are configurable via env. */
export async function fetchConnector(connector: string, fields: string, preset = 'last_7d'): Promise<Record<string, unknown>[]> {
  if (!env('WINDSOR_API_KEY')) throw new Error('WINDSOR_API_KEY is not set');
  const j = await jfetch<{ data?: Record<string, unknown>[] }>(
    `https://connectors.windsor.ai/${connector}?api_key=${env('WINDSOR_API_KEY')}&date_preset=${preset}&fields=${encodeURIComponent(fields)}`, { timeoutMs: 40000 });
  return j.data ?? [];
}
