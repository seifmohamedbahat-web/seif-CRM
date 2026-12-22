import { env } from '../env';
import { jfetch } from './http';

const ap = <T>(path: string, method = 'GET') => jfetch<T>(`https://api.apollo.io/api/v1${path}`, { method, headers: { 'x-api-key': env('APOLLO_API_KEY'), 'content-type': 'application/json', 'cache-control': 'no-cache' } });
type Person = { id: string; name?: string; first_name?: string; title?: string | null; email?: string | null; email_status?: string | null; has_email?: boolean; linkedin_url?: string | null };

export async function health() {
  const r = await ap<{ healthy: boolean; is_logged_in: boolean }>('/auth/health');
  if (!r.is_logged_in) throw new Error('Apollo does not accept this key');
}

/** The people who decide at a company, with their work email. Searching is free; each email found costs one Apollo credit. */
export async function decisionMakers(domain: string, max = 2) {
  const q = new URLSearchParams({ per_page: '10' });
  q.append('q_organization_domains_list[]', domain);
  for (const s of ['owner', 'founder', 'c_suite', 'partner', 'director', 'manager']) q.append('person_seniorities[]', s);
  const { people = [] } = await ap<{ people?: Person[] }>(`/mixed_people/api_search?${q}`, 'POST');
  const out: { name: string | null; email: string; position: string | null; verified: boolean }[] = [];
  for (const p of people.filter((x) => x.has_email !== false).slice(0, max)) {
    const { person } = await ap<{ person?: Person | null }>(`/people/match?${new URLSearchParams({ id: p.id })}`, 'POST');
    if (person?.email && /^\S+@\S+\.\S+$/.test(person.email) && !/email_not_unlocked/.test(person.email)) out.push({ name: person.name ?? null, email: person.email.toLowerCase(), position: person.title ?? null, verified: person.email_status === 'verified' });
  }
  return out;
}
