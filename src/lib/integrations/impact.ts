// impact.com partner API: programs you joined, commissions, and tracking links. Reads need a read-only token; links need write access to Tracking Links.
import { env } from '../env';
import { jfetch } from './http';

type Creds = { sid: string; token: string };
const saved = (): Creds => ({ sid: env('IMPACT_ACCOUNT_SID') ?? '', token: env('IMPACT_AUTH_TOKEN') ?? '' });
const HOST = 'https://api.impact.com';

async function call<T>(path: string, c: Creds, method = 'GET'): Promise<T> {
  try {
    return await jfetch<T>(HOST + path, { method, headers: { accept: 'application/json', authorization: `Basic ${Buffer.from(`${c.sid}:${c.token}`).toString('base64')}` } });
  } catch (e) {
    const code = (e as Error).message.slice(0, 3);
    if (code === '401') throw new Error('impact.com refused the Account SID or Auth Token. Copy both again from Settings → Technical → API.');
    if (code === '403') throw new Error('impact.com accepted the token, but it has no permission for this. Edit its scopes in Settings → Technical → API.');
    if (code === '429') throw new Error('impact.com is limiting requests. Try again in an hour.');
    throw e;
  }
}
const base = (c: Creds) => `/Mediapartners/${encodeURIComponent(c.sid)}`;

/** Every page of a list. The next address comes from impact.com, so only its own partner paths are followed. */
async function all<T>(path: string, key: string, c: Creds): Promise<T[]> {
  const out: T[] = [];
  let next: string | undefined = path;
  for (let i = 0; next && i < 20; i++) {
    const j: Record<string, unknown> = await call(next, c);
    out.push(...((j[key] as T[] | undefined) ?? []));
    const n: unknown = j['@nextpageuri'];
    next = typeof n === 'string' && /^\/mediapartners\//i.test(n) ? n : undefined;
  }
  return out;
}

type Campaign = { CampaignId: string; CampaignName: string; AdvertiserName?: string; ContractStatus?: string; TrackingLink?: string; AllowsDeeplinking?: string; DeeplinkDomains?: string[] };
export async function programs(c = saved()) {
  return (await all<Campaign>(`${base(c)}/Campaigns`, 'Campaigns', c)).map((p) => ({
    id: String(p.CampaignId), name: p.CampaignName, brand: p.AdvertiserName ?? null, status: p.ContractStatus ?? 'Unknown', link: p.TrackingLink || null, deep: p.AllowsDeeplinking === 'true', domains: p.DeeplinkDomains ?? [],
  }));
}

type Action = { Id: string; CampaignName: string; State: string; Payout: string; Currency: string; EventDate: string; ActionTrackerName?: string };
const DAY = 86_400_000;
/** Commissions of the last `days`. impact.com allows 45 days per request, so longer periods take several. */
export async function commissions(days = 90) {
  const c = saved(), seen = new Map<string, Action>(), end = Date.now(), iso = (t: number) => new Date(t).toISOString().replace(/\.\d+/, '');
  for (let to = end; to > end - days * DAY; to -= 45 * DAY) {
    const from = Math.max(to - 45 * DAY, end - days * DAY);
    for (const a of await all<Action>(`${base(c)}/Actions?StartDate=${iso(from)}&EndDate=${iso(to)}`, 'Actions', c)) if (!seen.has(a.Id)) seen.set(a.Id, a);
  }
  return [...seen.values()].map((a) => ({ id: a.Id, program: a.CampaignName, kind: a.ActionTrackerName ?? 'Action', state: a.State.toLowerCase() as 'pending' | 'approved' | 'reversed', amount: Number(a.Payout) || 0, currency: a.Currency, at: a.EventDate }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** Totals per state and currency. Reversed commissions are never paid, so they stay apart. */
export async function earnings(days = 90) {
  const list = await commissions(days), totals = new Map<string, { state: string; currency: string; total: number; count: number }>();
  for (const a of list) {
    const k = `${a.state} ${a.currency}`, t = totals.get(k) ?? { state: a.state, currency: a.currency, total: 0, count: 0 };
    t.total = Math.round((t.total + a.amount) * 100) / 100; t.count++; totals.set(k, t);
  }
  return { days, totals: [...totals.values()], latest: list.slice(0, 15) };
}

/** Your own tracking link for a program, found by name. `page` sends the visitor to that page instead of the program's front page. */
export async function trackingLink(program: string, page?: string) {
  const c = saved(), q = program.trim().toLowerCase(), joined = (await programs(c)).filter((p) => /^active$/i.test(p.status));
  const exact = joined.filter((p) => p.name.toLowerCase() === q || p.id === q), hits = exact.length ? exact : joined.filter((p) => `${p.name} ${p.brand ?? ''}`.toLowerCase().includes(q));
  if (!q || !hits.length) throw new Error(`No active program called "${program}". You have: ${joined.map((p) => p.name).join(', ') || 'none'}`);
  if (hits.length > 1) throw new Error(`Several programs match: ${hits.map((p) => p.name).join(', ')}. Which one?`);
  const [p] = hits;
  if (!page) { if (p.link) return { program: p.name, link: p.link }; }
  else {
    if (!URL.canParse(page) || !/^https?:$/.test(new URL(page).protocol)) throw new Error('Give the full address of the page, starting with https://');
    if (!p.deep) throw new Error(`${p.name} does not allow links to a chosen page. Its normal link: ${p.link ?? 'none'}`);
  }
  const r = await call<{ TrackingURL?: string }>(`${base(c)}/Programs/${encodeURIComponent(p.id)}/TrackingLinks${page ? `?DeepLink=${encodeURIComponent(page)}` : ''}`, c, 'POST');
  if (!r.TrackingURL) throw new Error('impact.com did not return a link');
  return { program: p.name, link: r.TrackingURL };
}
