import { jfetch } from './http';
import { access } from './signin';

const hu = async <T>(path: string) => { const a = await access('hunter'); return jfetch<T>(`https://api.hunter.io/v2${path}`, { headers: { authorization: `Bearer ${a.key ?? a.token}` } }); };

export async function domainEmails(domain: string): Promise<{ email: string; position?: string; confidence?: number }[]> {
  const j = await hu<{ data?: { emails?: { value: string; position?: string; confidence?: number }[] } }>(`/domain-search?domain=${encodeURIComponent(domain)}&limit=3`);
  return (j.data?.emails ?? []).map((e) => ({ email: e.value, position: e.position, confidence: e.confidence }));
}

export const account = () => hu<{ data: { requests: unknown } }>('/account');
