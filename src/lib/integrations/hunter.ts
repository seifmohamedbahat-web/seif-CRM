import { env } from '../env';
import { jfetch } from './http';

export async function domainEmails(domain: string): Promise<{ email: string; position?: string; confidence?: number }[]> {
  if (!env('HUNTER_API_KEY')) return [];
  const j = await jfetch<{ data?: { emails?: { value: string; position?: string; confidence?: number }[] } }>(
    `https://api.hunter.io/v2/domain-search?domain=${encodeURIComponent(domain)}&limit=3&api_key=${env('HUNTER_API_KEY')}`);
  return (j.data?.emails ?? []).map((e) => ({ email: e.value, position: e.position, confidence: e.confidence }));
}

export const account = () => jfetch<{ data: { requests: unknown } }>(`https://api.hunter.io/v2/account?api_key=${env('HUNTER_API_KEY')}`);
