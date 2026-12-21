import { env, has } from '../env';

export type Domain = { name: string; expires: string; expired: boolean; autoRenew: boolean };
export const namecheapConfigured = () => has('NAMECHEAP_API_USER', 'NAMECHEAP_API_KEY', 'NAMECHEAP_CLIENT_IP');

/** Reads the attributes out of Namecheap's XML answer. Exported for tests. */
export function parseDomains(xml: string): Domain[] {
  if (!/Status="OK"/.test(xml)) throw new Error(`Namecheap: ${xml.match(/<Error\b[^>]*>([^<]*)</)?.[1] ?? 'unexpected answer'}`);
  return [...xml.matchAll(/<Domain\s+([^>]*?)\/?>/g)].map(([, attrs]) => {
    const a = (k: string) => attrs.match(new RegExp(`\\b${k}="([^"]*)"`))?.[1] ?? '';
    const [m, d, y] = a('Expires').split('/');
    return { name: a('Name'), expires: y ? `${y}-${m}-${d}` : '', expired: a('IsExpired') === 'true', autoRenew: a('AutoRenew') === 'true' };
  });
}

/** Read-only: lists your domains and when they expire. */
export async function listDomains(): Promise<Domain[]> {
  const user = env('NAMECHEAP_API_USER');
  const r = await fetch('https://api.namecheap.com/xml.response', {
    method: 'POST', signal: AbortSignal.timeout(20_000),
    body: new URLSearchParams({ ApiUser: user, UserName: user, ApiKey: env('NAMECHEAP_API_KEY'), ClientIp: env('NAMECHEAP_CLIENT_IP'), Command: 'namecheap.domains.getList', PageSize: '100', SortBy: 'EXPIREDATE' }),
  });
  return parseDomains(await r.text());
}
