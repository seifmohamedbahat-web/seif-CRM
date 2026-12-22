import { env, has } from '../env';

export type Domain = { name: string; expires: string; expired: boolean; /** Only the Namecheap API knows this. */ autoRenew?: boolean; onHold?: boolean; /** Why the date is missing. */ note?: string };
const hasApi = () => has('NAMECHEAP_API_USER', 'NAMECHEAP_API_KEY', 'NAMECHEAP_CLIENT_IP');
export const namecheapConfigured = () => hasApi() || has('NAMECHEAP_DOMAINS');

/** "https://Shop.com/, www.other.net" → ['shop.com', 'other.net'] */
export const domainNames = (text: string): string[] =>
  [...new Set(text.toLowerCase().split(/[\s,]+/).map((d) => d.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '')).filter(Boolean))];
export const isDomain = (d: string) => /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(d);

/** Reads the attributes out of Namecheap's XML answer. Exported for tests. */
export function parseDomains(xml: string): Domain[] {
  if (!/Status="OK"/.test(xml)) throw new Error(`Namecheap: ${xml.match(/<Error\b[^>]*>([^<]*)</)?.[1] ?? 'unexpected answer'}`);
  return [...xml.matchAll(/<Domain\s+([^>]*?)\/?>/g)].map(([, attrs]) => {
    const a = (k: string) => attrs.match(new RegExp(`\\b${k}="([^"]*)"`))?.[1] ?? '';
    const [m, d, y] = a('Expires').split('/');
    return { name: a('Name'), expires: y ? `${y}-${m}-${d}` : '', expired: a('IsExpired') === 'true', autoRenew: a('AutoRenew') === 'true' };
  });
}

/** The official list of who answers for .com, .net and the rest. */
let list: Promise<[endings: string[], addresses: string[]][]> | undefined;
const registries = () => (list ??= fetch('https://data.iana.org/rdap/dns.json', { signal: AbortSignal.timeout(15_000) })
  .then(async (r) => ((await r.json()) as { services: [string[], string[]][] }).services).catch((e) => { list = undefined; throw e; }));

/** What the registry says about one name. "Hold" means the registrar switched the domain off, for example over an unconfirmed email. */
async function fromRegistry(name: string): Promise<Domain> {
  const none = (note: string) => ({ name, expires: '', expired: false, note }), ending = name.split('.').pop()!;
  const base = (await registries()).find(([e]) => e.includes(ending))?.[1].find((a) => a.startsWith('https:'));
  if (!base) return none(`.${ending} has no public list of dates. Look in Namecheap`);
  const r = await fetch(`${base.replace(/\/$/, '')}/domain/${name}`, { headers: { accept: 'application/rdap+json' }, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) return none(r.status === 404 ? 'Nobody owns this name' : `The registry answered ${r.status}. Try again in a minute`);
  const j = (await r.json()) as { events?: { eventAction: string; eventDate: string }[]; status?: string[] };
  const at = j.events?.find((e) => e.eventAction === 'expiration')?.eventDate ?? '';
  return { name, expires: at.slice(0, 10), expired: !!at && new Date(at) < new Date(), onHold: !!j.status?.some((s) => /hold/i.test(s)) };
}

/** Read-only: your domains and when they expire. Namecheap opens its API only to bigger accounts; for the rest, the names are enough. */
export async function listDomains(): Promise<Domain[]> {
  if (!hasApi()) return (await Promise.all(domainNames(env('NAMECHEAP_DOMAINS')).map(fromRegistry))).sort((a, b) => a.expires.localeCompare(b.expires));
  const user = env('NAMECHEAP_API_USER');
  const r = await fetch('https://api.namecheap.com/xml.response', {
    method: 'POST', signal: AbortSignal.timeout(20_000),
    body: new URLSearchParams({ ApiUser: user, UserName: user, ApiKey: env('NAMECHEAP_API_KEY'), ClientIp: env('NAMECHEAP_CLIENT_IP'), Command: 'namecheap.domains.getList', PageSize: '100', SortBy: 'EXPIREDATE' }),
  });
  return parseDomains(await r.text());
}
