import Link from 'next/link';
import { redirect } from 'next/navigation';
import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { isClient } from '@/lib/clients';
import { Card, Empty, PageHeader, StatusTag } from '@/components/ui';
import { QuickAdd } from '@/components/quick-add';
import { fmtDate, sums } from '@/lib/util';

export const metadata = { title: 'Clients' };
export const dynamic = 'force-dynamic';

export default async function Clients({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const u = await pageAccess('leads', 'view');
  if (u.role === 'client_builder') redirect('/leads');
  const { q = '' } = await searchParams;
  const like = `%${q}%`;
  const showMoney = can(u.role, 'money', 'full');
  const edit = can(u.role, 'leads', 'edit');
  const rows = await sql`select c.id, c.name, c.status, c.industry, c.city, c.phone, ct.name contact, ct.email,
      (select count(*)::int from client_projects p where p.company_id = c.id) projects,
      (select count(*)::int from client_projects p where p.company_id = c.id and not p.handed_over) open_projects,
      (select json_agg(x) from (select currency, sum(amount)::float total from payments where company_id = c.id group by currency) x) paid,
      (select min(due_at) from followups f where f.company_id = c.id and f.done_at is null) next_followup
    from companies c left join lateral (select name, email from contacts where company_id = c.id order by is_primary desc, created_at limit 1) ct on true
    where ${isClient()} and (c.name ilike ${like} or ct.name ilike ${like} or ct.email ilike ${like} or c.phone ilike ${like})
    order by c.updated_at desc limit 300`;
  return (
    <>
      <PageHeader title="Clients" sub="Everyone who works with you. A lead becomes a client when they pay, or when you mark them." actions={edit && <QuickAdd kinds={['client']} label="Add client" />} />
      <Card>
        <form method="get" className="flex gap-2 border-b border-white/[0.07] p-3"><input name="q" defaultValue={q} aria-label="Search clients" placeholder="Search name, contact, email or phone" className="field" /><button className="btn-ghost">Search</button></form>
        {rows.length === 0 ? <Empty title={q ? 'No client matches' : 'No clients yet'} sub={q ? 'Try another name, email or phone.' : 'Add the clients you already work with.'} action={!q && edit && <QuickAdd kinds={['client']} label="Add client" />} /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead><tr className="border-b border-white/[0.07]"><th className="th">Client</th><th className="th">Contact</th><th className="th">Stage</th><th className="th">Projects</th>{showMoney && <th className="th">Paid</th>}<th className="th">Next follow-up</th></tr></thead>
              <tbody className="divide-y divide-white/[0.05]">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-white/[0.025]">
                    <td className="td"><Link href={`/leads/${r.id}`} className="block"><div dir="auto" className="font-medium">{r.name}</div><div className="mt-0.5 text-xs text-white/60">{[r.industry, r.city].filter(Boolean).join(', ')}</div></Link></td>
                    <td className="td"><div dir="auto">{r.contact ?? '—'}</div><div className="mt-0.5 text-xs text-white/60" dir="ltr">{r.phone ?? r.email}</div></td>
                    <td className="td"><StatusTag status={r.status} /></td>
                    <td className="td tabular-nums">{r.projects ? `${r.open_projects} open of ${r.projects}` : '—'}</td>
                    {showMoney && <td className="td whitespace-nowrap tabular-nums">{sums(r.paid)}</td>}
                    <td className="td text-xs text-white/60">{fmtDate(r.next_followup)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
