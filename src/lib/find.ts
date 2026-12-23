// Finds clients, deals and invoices by a few letters, for the search at the top. Each role finds only what it may open.
import { look, sql } from './db';
import { invoiceNo } from './invoices';
import { can, type Role } from './rbac';

export type Found = { kind: 'Client' | 'Lead' | 'Deal' | 'Invoice'; label: string; sub: string | null; href: string };
export async function find(q: string, role: Role, userId?: string): Promise<Found[]> {
  const t = q.trim().replace(/[%_\\]/g, ''); if (t.length < 2) return [];
  const like = `%${t}%`, own = role === 'client_builder' ? sql`and c.assigned_to = ${userId ?? null}` : sql``, full = can(role, 'money', 'full');
  const [people, deals, bills] = await Promise.all([
    can(role, 'leads') || full ? look`select c.id, c.name, c.is_client, c.phone, c.city from companies c where (c.name ilike ${like} or c.phone ilike ${like} or exists (select 1 from contacts x where x.company_id = c.id and (x.name ilike ${like} or x.email ilike ${like}))) ${own} order by c.is_client desc, c.updated_at desc limit 6` : [],
    can(role, 'deals') ? look`select p.id, p.name, c.name client from client_projects p left join companies c on c.id = p.company_id where (p.name ilike ${like} or c.name ilike ${like} or p.vercel_url ilike ${like}) ${own} order by p.created_at desc limit 5` : [],
    full ? look`select r.id, r.number::text n, r.title, coalesce(c.name, r.client_name) client from payment_requests r left join companies c on c.id = r.company_id where r.title ilike ${like} or c.name ilike ${like} or r.client_name ilike ${like} or ('inv-' || lpad(r.number::text, 4, '0')) ilike ${like} order by r.number desc limit 5` : [],
  ]);
  return [...people.map((c) => ({ kind: c.is_client ? 'Client' as const : 'Lead' as const, label: c.name, sub: c.phone ?? c.city, href: `/leads/${c.id}` })), ...deals.map((d) => ({ kind: 'Deal' as const, label: d.name, sub: d.client, href: `/projects/${d.id}` })), ...bills.map((b) => ({ kind: 'Invoice' as const, label: `${invoiceNo(b.n)} ${b.title}`, sub: b.client, href: `/invoices#${b.id}` }))];
}
