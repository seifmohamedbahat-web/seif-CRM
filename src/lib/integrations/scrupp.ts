// Scrupp, in the place of Tomba: the people who decide at a company and their work emails, from the address of its website.
// Its free plan gives 100 credits a month with no card, and a search is charged only when an email is found.
import { callTool } from './mcp';
import { access, SERVICES } from './signin';
import { EMAIL_RE } from '../util';

type Found = { name: string | null; email: string; position: string | null; verified: boolean };
const KEY = /^(email|work_email|mail|address)$/i;
/** Every object of the answer that carries an email, whatever the shape of the answer is. */
function walk(x: unknown, out: Found[]) {
  if (Array.isArray(x)) { for (const i of x) walk(i, out); return; }
  if (!x || typeof x !== 'object') return;
  const o = x as Record<string, unknown>, mail = Object.entries(o).find(([k, v]) => KEY.test(k) && typeof v === 'string')?.[1] as string | undefined;
  if (mail && /^\S+@\S+\.\S+$/.test(mail.trim())) {
    const s = (k: string) => (typeof o[k] === 'string' && o[k] ? (o[k] as string) : null), status = String(s('email_status') ?? s('status') ?? s('verification') ?? '');
    out.push({ email: mail.trim().toLowerCase(), name: s('full_name') ?? s('name') ?? ([s('first_name'), s('last_name')].filter(Boolean).join(' ') || null), position: s('title') ?? s('position') ?? s('job_title') ?? s('role'), verified: /^(valid|verified|deliverable)$/i.test(status) });
  }
  for (const v of Object.values(o)) if (v && typeof v === 'object') walk(v, out);
}

/** The tools of the server are looked up by what they do, because the server does not promise names. */
const TOOLS = [/decision/i, /company.*(email|contact)|domain.*(email|search)/i, /find.*email/i];
export async function companyEmails(domain: string, max = 3) {
  const token = (await access('scrupp')).token!, found: Found[] = [];
  const r = await callTool<unknown>(SERVICES.scrupp.mcp, token, TOOLS, (inputs) => {
    const a: Record<string, unknown> = {};
    for (const k of Object.keys(inputs)) { if (/domain|website|url|company/i.test(k)) a[k] = domain; else if (/limit|max|count|size/i.test(k)) a[k] = max; }
    return Object.keys(a).length ? a : { domain };
  });
  walk(r, found);
  if (!found.length) for (const e of (typeof r === 'string' ? r : JSON.stringify(r)).match(EMAIL_RE) ?? []) found.push({ email: e.toLowerCase(), name: null, position: null, verified: false });
  const own = (e: string) => e.endsWith(`@${domain}`) || e.endsWith(`.${domain}`);
  return [...new Map(found.filter((f) => own(f.email)).map((f) => [f.email, f])).values()].sort((a, b) => Number(!!b.name) - Number(!!a.name) || Number(b.verified) - Number(a.verified)).slice(0, max);
}

export async function health(): Promise<string> {
  await access('scrupp');
  return 'Scrupp accepts the sign-in';
}
