import Link from 'next/link';
import { openPage } from '@/lib/auth';
import { look as sql } from '@/lib/db';
import { invoices, notInvoiced } from '@/lib/invoices';
import { publicUrl } from '@/lib/local';
import { Card, Empty, PageHeader, Stat, Stats } from '@/components/ui';
import { InvoiceRow, NewInvoice } from '@/components/invoice-ui';
import { cn, sums } from '@/lib/util';

export const metadata = { title: 'Invoices' };
export const dynamic = 'force-dynamic';

const FILTERS = [['', 'All'], ['open', 'Not paid'], ['late', 'Late'], ['paid', 'Paid']] as const;
export default async function Invoices({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await openPage('/invoices');
  const { show = '' } = await searchParams;
  const [all, rest, companies, deals] = await Promise.all([invoices(), notInvoiced(), sql`select id, name from companies where status <> 'unsubscribed' order by updated_at desc limit 500`, sql`select p.id, p.name, p.company_id, c.name client, p.currency, greatest(p.price - coalesce((select sum(amount) from payments where project_id = p.id and currency = p.currency), 0), 0)::float rest from client_projects p left join companies c on c.id = p.company_id where p.status <> 'lost' order by p.created_at desc limit 200`]);
  const live = all.filter((i) => i.status !== 'cancelled'), by = (f: (i: (typeof all)[number]) => boolean, key: 'amount') => sums(Object.entries(Object.groupBy(live.filter(f), (i) => i.currency)).map(([currency, l]) => ({ currency, total: l!.reduce((n, i) => n + i[key], 0) })), '0 EGP');
  const rows = live.filter((i) => (show === 'open' ? ['unpaid', 'late', 'check'].includes(i.status) : show === 'late' ? i.status === 'late' : show === 'paid' ? i.status === 'paid' : true));
  const n = (f: (i: (typeof all)[number]) => boolean) => live.filter(f).length;
  return (
    <>
      <PageHeader title="Invoices" sub="Who has to pay what, until when, and whether it is paid. Each invoice has a private link where your client sees how to pay you." actions={<NewInvoice companies={companies as never} deals={deals as never} />} />
      <Stats className="mb-4">
        <Stat label="Waiting for money" value={by((i) => ['unpaid', 'late', 'check'].includes(i.status), 'amount')} hint={`${n((i) => ['unpaid', 'late', 'check'].includes(i.status))} invoices`} />
        <Stat label="Late" value={by((i) => i.status === 'late', 'amount')} tone={n((i) => i.status === 'late') ? 'warn' : 'default'} hint={`${n((i) => i.status === 'late')} invoices`} />
        <Stat label="Paid" value={by((i) => i.status === 'paid', 'amount')} hint={`${n((i) => i.status === 'paid')} invoices`} />
        <Stat label="Not on an invoice yet" value={sums(Object.entries(Object.groupBy(rest, (r) => r.currency)).map(([currency, l]) => ({ currency, total: l!.reduce((x, r) => x + r.rest, 0) })), '0 EGP')} hint={`${rest.length} deals with money left`} />
      </Stats>
      <nav aria-label="Filter" className="mb-4 flex flex-wrap gap-x-5 gap-y-2 border-b border-line text-sm">{FILTERS.map(([k, name]) => <Link key={k} href={k ? `/invoices?show=${k}` : '/invoices'} className={cn('-mb-px border-b-2 pb-2', show === k ? 'border-brand-500 text-white' : 'border-transparent text-white/60 hover:text-white')}>{name}</Link>)}</nav>
      <Card>
        {rows.length === 0 ? <Empty title={all.length ? 'Nothing here' : 'No invoices yet'} sub={all.length ? undefined : 'Write the first one for a deal: your client gets a link and pays you the way you like.'} action={!all.length && <NewInvoice companies={companies as never} deals={deals as never} />} /> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[820px]"><thead><tr className="border-b border-line"><th className="th">No.</th><th className="th">Client</th><th className="th text-right">Amount</th><th className="th">Date</th><th className="th">State</th><th className="th" aria-label="Actions" /></tr></thead>
            <tbody className="divide-y divide-line">{rows.map((i) => <InvoiceRow key={i.id} i={i} url={`${publicUrl()}/pay/${i.token}`} />)}</tbody></table></div>
        )}
      </Card>
      {rest.length > 0 && !show && (
        <Card className="mt-4">
          <div className="border-b border-brand/60 px-5 py-4"><h2 className="text-sm font-semibold">Deals with money that is not on an invoice</h2></div>
          <ul className="divide-y divide-line">{rest.slice(0, 8).map((r) => <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm"><span className="min-w-0 flex-1"><Link href={`/projects/${r.id}`} dir="auto" className="font-medium hover:text-brand-400">{r.name}</Link>{r.client && <span dir="auto" className="text-white/60">, {r.client}</span>}</span><span className="tabular-nums text-white/75">{sums([{ currency: r.currency, total: r.rest }])} left</span><NewInvoice className="btn-ghost btn-sm" label="Write an invoice" companies={companies as never} deals={deals as never} deal={r.id} /></li>)}</ul>
        </Card>
      )}
    </>
  );
}
