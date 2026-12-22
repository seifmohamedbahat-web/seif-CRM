import Link from 'next/link';
import { redirect } from 'next/navigation';
import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { isClient } from '@/lib/clients';
import { Card, Delta, Empty, PageHeader, Stat, Stats, StatusTag } from '@/components/ui';
import { QuickAdd } from '@/components/quick-add';
import { fmtDate, money, sums } from '@/lib/util';
import { SITE_COLUMNS, siteAndDeal, type SiteAndDeal } from '@/lib/deals';
import { SiteLinks } from '@/components/site-links';
import { rangeOf } from '@/lib/range';
import { dealStats, moneyStats } from '@/lib/stats';

export const metadata = { title: 'Clients' };
export const dynamic = 'force-dynamic';

export default async function Clients({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const u = await pageAccess('leads', 'view');
  if (u.role === 'client_builder') redirect('/leads');
  const { q = '' } = await searchParams;
  const like = `%${q}%`;
  const showMoney = can(u.role, 'money', 'full');
  const edit = can(u.role, 'leads', 'edit');
  const year = rangeOf({ range: '365' });
  const [m, d, rows] = await Promise.all([showMoney ? moneyStats(year) : null, showMoney ? dealStats(year) : null, sql`select c.id, c.name, c.status, c.industry, c.city, c.phone, ct.name contact, ct.email,
      ${SITE_COLUMNS()},
      (select json_agg(x) from (select currency, sum(amount)::float total from payments where company_id = c.id group by currency) x) paid,
      (select min(due_at) from followups f where f.company_id = c.id and f.done_at is null) next_followup
    from companies c left join lateral (select name, email from contacts where company_id = c.id order by is_primary desc, created_at limit 1) ct on true ${siteAndDeal()}
    where ${isClient()} and (c.name ilike ${like} or ct.name ilike ${like} or ct.email ilike ${like} or c.phone ilike ${like})
    order by c.updated_at desc limit 300`]);
  const best = m?.clients.reduce((n, c) => n + c.total, 0) ?? 0;
  return (
    <>
      <PageHeader title="Clients" sub="Everyone who works with you. A lead becomes a client when they pay, or when you mark them." actions={edit && <QuickAdd kinds={['client']} label="Add client" />} />
      {m && d && (
        <Stats className="mb-4">
          <Stat label="Clients" value={rows.length} hint={`${m.clients.length} paid in the last 365 days`} />
          <Stat label="Paid by clients" value={money(Math.round(best))} delta={<Delta now={m.total} before={m.before} than="the 365 days before" />} hint="Last 365 days, in EGP" />
          <Stat label="Average for each client" value={money(m.clients.length ? Math.round(best / m.clients.length) : 0)} hint={m.clients[0] ? `Best: ${m.clients[0].name}` : undefined} />
          <Stat label="Still to be paid" value={sums(d.left, '0 EGP')} hint={`${d.active} sites in progress`} />
        </Stats>
      )}
      <Card>
        <form method="get" className="flex gap-2 border-b border-white/[0.07] p-3"><input name="q" defaultValue={q} aria-label="Search clients" placeholder="Search name, contact, email or phone" className="field" /><button className="btn-ghost">Search</button></form>
        {rows.length === 0 ? <Empty title={q ? 'No client matches' : 'No clients yet'} sub={q ? 'Try another name, email or phone.' : 'Add the clients you already work with.'} action={!q && edit && <QuickAdd kinds={['client']} label="Add client" />} /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead><tr className="border-b border-white/[0.07]"><th className="th">Client</th><th className="th">Contact</th><th className="th">Stage</th><th className="th">Website and deal</th>{showMoney && <th className="th">Paid</th>}<th className="th">Next follow-up</th></tr></thead>
              <tbody className="divide-y divide-white/[0.05]">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-white/[0.025]">
                    <td className="td"><Link href={`/leads/${r.id}`} className="block"><div dir="auto" className="font-medium">{r.name}</div><div className="mt-0.5 text-xs text-white/60">{[r.industry, r.city].filter(Boolean).join(', ')}</div></Link></td>
                    <td className="td"><div dir="auto">{r.contact ?? '—'}</div><div className="mt-0.5 text-xs text-white/60" dir="ltr">{r.phone ?? r.email}</div></td>
                    <td className="td"><StatusTag status={r.status} /></td>
                    <td className="td"><SiteLinks s={r as unknown as SiteAndDeal} price={showMoney} /></td>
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
