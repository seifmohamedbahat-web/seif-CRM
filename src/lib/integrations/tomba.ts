// Tomba, in the place of Hunter: the email addresses that the public web shows for the domain of a company.
// Its free plan has 25 searches a month and 5 a day. A search that finds nothing costs nothing.
import { callTool } from './mcp';
import { access, SERVICES } from './signin';

type Email = { email?: string; full_name?: string | null; first_name?: string | null; last_name?: string | null; position?: string | null; type?: string | null; verification?: { status?: string | null } | null };
const ask = async <T,>(tool: string, args: Record<string, unknown> = {}) => callTool<T>(SERVICES.tomba.mcp, (await access('tomba')).token!, tool, args);

/** People first, then the general address. Addresses that are known to be dead are left out. */
export async function companyEmails(domain: string, max = 3) {
  const r = await ask<{ data?: { emails?: Email[] } }>('domain_search', { domain, limit: 10, page: 1 }), own = (e: string) => e.endsWith(`@${domain}`) || e.endsWith(`.${domain}`);
  return (r.data?.emails ?? []).map((e) => ({ name: e.full_name || [e.first_name, e.last_name].filter(Boolean).join(' ') || null, email: String(e.email ?? '').trim().toLowerCase(), position: e.position || null, verified: e.verification?.status === 'valid', dead: e.verification?.status === 'invalid' }))
    .filter((e) => /^\S+@\S+\.\S+$/.test(e.email) && own(e.email) && !e.dead)
    .sort((a, b) => Number(!!b.name) - Number(!!a.name) || Number(b.verified) - Number(a.verified)).slice(0, max)
    .map(({ name, email, position, verified }) => ({ name, email, position, verified }));
}

export async function health(): Promise<string> {
  const r = await ask<{ data?: { email?: string; pricing?: { name?: string } } }>('account_info');
  return `Tomba accepts the sign-in${r.data?.pricing?.name ? `, ${r.data.pricing.name} plan` : ''}`;
}
