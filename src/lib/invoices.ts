// Invoices: who has to pay what, until when, and whether it is paid. Each one is also a private page where the client sees how to pay.
import { look, sql } from './db';
import { randomToken } from './crypto';
import { CURRENCIES } from './deal-status';
import { notify } from './notify';
import { isWebsite, type MoneyFrom } from './payments';
import { cairoToday } from './range';
import { money } from './util';

export type InvoiceStatus = 'paid' | 'check' | 'unpaid' | 'late' | 'cancelled';
export type Invoice = { id: string; no: string; token: string; title: string; client: string | null; company_id: string | null; project_id: string | null; deal: string | null; amount: number; currency: string; status: InvoiceStatus; issued: Date; due: string | null; paid_at: Date | null; method: string | null; ref: string | null };
export type NewInvoice = { companyId?: string | null; /** Somebody who is not in the CRM. */ clientName?: string | null; projectId?: string | null; title: string; amount: number; currency?: string; /** 2027-01-15 */ due?: string | null; kind?: 'deposit' | 'balance' | 'other'; source?: MoneyFrom };
export const invoiceNo = (n: number | string) => `INV-${String(n).padStart(4, '0')}`;

export async function createInvoice(o: NewInvoice, by: string): Promise<{ id: string; token: string; no: string }> {
  const title = o.title?.trim().slice(0, 200), currency = (o.currency ?? 'EGP').toUpperCase(), [deal] = o.projectId ? await sql`select company_id, kind from client_projects where id = ${o.projectId}` : [];
  if (o.projectId && !deal) throw new Error('This deal does not exist any more');
  const company = o.companyId || deal?.company_id || null, name = company ? null : o.clientName?.trim().slice(0, 120) || null;
  if (!company && !name) throw new Error('Choose the client, or write a name');
  if (!title) throw new Error('What is the invoice for?');
  if (!(o.amount > 0 && o.amount < 1e9)) throw new Error('Enter an amount');
  if (!CURRENCIES.includes(currency)) throw new Error(`Unknown currency. Use one of: ${CURRENCIES.join(', ')}`);
  if (o.due && !(/^20\d\d-\d\d-\d\d$/.test(o.due) && Date.parse(o.due))) throw new Error('Choose the date it has to be paid');
  const source = deal && isWebsite(o.source ?? 'website_custom') ? `website_${deal.kind}` : o.source ?? 'website_custom';
  const [r] = await sql`insert into payment_requests (token, company_id, client_name, project_id, title, amount, currency, kind, source, due_at, created_by) values (${randomToken(18)}, ${company}, ${name}, ${o.projectId || null}, ${title}, ${o.amount}, ${currency}, ${o.kind ?? 'deposit'}, ${source}, ${o.due || null}, ${by}) returning id, token, number`;
  return { id: r.id, token: r.token, no: invoiceNo(r.number) };
}

export async function invoices(today = cairoToday()): Promise<Invoice[]> {
  const rows = await look`select r.id, r.number::text n, r.token, r.title, coalesce(c.name, r.client_name) client, r.company_id, r.project_id, p.name deal, r.amount::float amount, r.currency, r.status, r.created_at issued, to_char(r.due_at, 'YYYY-MM-DD') due, r.paid_at, r.payer_method method, r.payer_ref ref
    from payment_requests r left join companies c on c.id = r.company_id left join client_projects p on p.id = r.project_id order by r.number desc limit 500`;
  return rows.map(({ n, ...r }) => ({ ...r, no: invoiceNo(n), status: r.status === 'submitted' ? 'check' : r.status === 'open' ? (r.due && r.due < today ? 'late' : 'unpaid') : r.status })) as unknown as Invoice[];
}
/** Deals with money left that is not on an open invoice yet. */
export const notInvoiced = async () => (await look`select * from (select p.id, p.name, p.company_id, c.name client, p.currency, p.price::float - coalesce((select sum(amount) from payments where project_id = p.id and currency = p.currency), 0)::float - coalesce((select sum(amount) from payment_requests r where r.project_id = p.id and r.currency = p.currency and r.status in ('open', 'submitted')), 0)::float rest
  from client_projects p left join companies c on c.id = p.company_id where p.price > 0 and p.status not in ('offer', 'lost')) x where rest > 0 order by rest desc limit 50`) as unknown as { id: string; name: string; company_id: string | null; client: string | null; currency: string; rest: number }[];

/** Once for each invoice, on the day after it had to be paid. */
export async function tellLate(today = cairoToday()) {
  const l = await sql`update payment_requests r set told_late = true where status = 'open' and due_at < ${today}::date and not told_late returning number::text n, title, amount::float amount, currency, coalesce((select name from companies c where c.id = r.company_id), client_name) client`;
  for (const r of l) await notify({ kind: 'payment', title: `${r.client} did not pay ${invoiceNo(r.n)} yet`, body: `${r.title}, ${money(r.amount, r.currency)}. A reminder with the link is ready in Invoices.`, href: '/invoices' });
  return l.length;
}
