import { jfetch } from './http';
import { callTool } from './mcp';
import { access, SERVICES } from './signin';

type Person = { id: string; name?: string; first_name?: string; title?: string | null; email?: string | null; email_status?: string | null; has_email?: boolean; linkedin_url?: string | null };
type Args = Record<string, string | string[] | number | boolean>;

/** A pasted key uses Apollo's API. A sign-in uses the same searches on Apollo's own server, which also works on a free account. */
async function ap<T>(path: string, tool: string, args: Args = {}, method = 'POST'): Promise<T> {
  const a = await access('apollo');
  if (a.token) return callTool<T>(SERVICES.apollo.mcp, a.token, tool, args);
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(args)) if (Array.isArray(v)) v.forEach((x) => q.append(`${k}[]`, x)); else q.set(k, String(v));
  return jfetch<T>(`https://api.apollo.io/api/v1${path}?${q}`, { method, headers: { 'x-api-key': a.key!, 'content-type': 'application/json', 'cache-control': 'no-cache' } });
}

export async function health(): Promise<string> {
  const r = await ap<{ healthy?: boolean; is_logged_in?: boolean; effective_num_lead_credits?: number }>('/auth/health', 'apollo_users_api_profile', (await access('apollo')).token ? { include_credit_usage: true } : {}, 'GET');
  if (r.is_logged_in === false) throw new Error('Apollo does not accept this key');
  return r.effective_num_lead_credits === undefined ? 'Apollo accepts the key' : `Apollo: ${r.effective_num_lead_credits} credits`;
}

/** The people who decide at a company, with their work email. Searching is free; each email found costs one Apollo credit. */
export async function decisionMakers(domain: string, max = 2) {
  const { people = [] } = await ap<{ people?: Person[] }>('/mixed_people/api_search', 'apollo_mixed_people_api_search', { per_page: 10, q_organization_domains_list: [domain], person_seniorities: ['owner', 'founder', 'c_suite', 'partner', 'director', 'manager'] });
  const out: { name: string | null; email: string; position: string | null; verified: boolean }[] = [];
  for (const p of people.filter((x) => x.has_email !== false).slice(0, max)) {
    const { person } = await ap<{ person?: Person | null }>('/people/match', 'apollo_people_match', { id: p.id });
    if (person?.email && /^\S+@\S+\.\S+$/.test(person.email) && !/email_not_unlocked/.test(person.email)) out.push({ name: person.name ?? null, email: person.email.toLowerCase(), position: person.title ?? null, verified: person.email_status === 'verified' });
  }
  return out;
}
