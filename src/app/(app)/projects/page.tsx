import Link from 'next/link';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { allDeals } from '@/lib/deals';
import { DEAL_STATUS, type DealStatus } from '@/lib/deal-status';
import { nice, rangeOf, type RangeQuery } from '@/lib/range';
import { dealStats } from '@/lib/stats';
import { Card, Delta, Empty, PageHeader, Stat, Stats } from '@/components/ui';
import { DealView } from '@/components/deal-ui';
import { QuickAdd } from '@/components/quick-add';
import { RangePicker } from '@/components/range-picker';
import { cn, sums } from '@/lib/util';

export const metadata = { title: 'Deals' };
export const dynamic = 'force-dynamic';

export default async function Deals({ searchParams }: { searchParams: Promise<RangeQuery & { status?: string }> }) {
  const u = await pageAccess('demos', 'view'), sp = await searchParams;
  const full = can(u.role, 'money', 'full'), edit = can(u.role, 'demos', 'edit');
  const range = rangeOf(sp, 365), status = sp.status && Object.hasOwn(DEAL_STATUS, sp.status) ? (sp.status as DealStatus) : null;
  const [all, s, before] = await Promise.all([allDeals(u.role === 'client_builder' ? u.id : undefined), full ? dealStats(range) : null, full && range.prev ? dealStats(range.prev) : null]);
  const rows = all.filter((d) => !status || d.status === status), than = range.prev ? `${nice(range.prev.from)} to ${nice(range.prev.to)}` : undefined;
  const qs = (st: string | null) => { const p = new URLSearchParams(); for (const k of ['range', 'from', 'to'] as const) if (typeof sp[k] === 'string') p.set(k, sp[k]); if (st) p.set('status', st); return `/projects?${p}`; };
  return (
    <>
      <PageHeader title="Deals" sub="Every website you offered, build or delivered: what you agreed, the price, what is paid and where the site is." actions={can(u.role, 'demos', 'full') && <QuickAdd kinds={['deal']} label="Add a deal" />} />
      {s && (
        <>
          <div className="mb-4"><RangePicker range={range} /></div>
          <Stats className="mb-3">
            <Stat label="Won" value={s.won} delta={before && <Delta now={s.won} before={before.won} than={than} />} hint={s.winRate === null ? 'No answer yet' : `${s.winRate}% of the answers were yes`} />
            <Stat label="Average price" value={sums(s.average)} hint={`${s.delivered} delivered${s.days ? `, in ${s.days} days on average` : ''}`} />
            <Stat label="Offers waiting" value={sums(s.offered, '0 EGP')} hint={`${s.offers} ${s.offers === 1 ? 'offer' : 'offers'} without an answer`} />
            <Stat label="Still to be paid" value={sums(s.left, '0 EGP')} hint={s.late ? `${s.late} ${s.late === 1 ? 'site is' : 'sites are'} late` : `${s.active} in progress`} tone={s.late ? 'warn' : 'default'} />
          </Stats>
        </>
      )}
      <div className="mb-4 mt-5 flex flex-wrap gap-x-5 gap-y-2 border-b border-white/10 text-sm" aria-label="Filter by status">
        {[null, ...(Object.keys(DEAL_STATUS) as DealStatus[])].map((k) => { const n = k ? all.filter((d) => d.status === k).length : all.length; return (!k || n > 0) && <Link key={k ?? 'all'} href={qs(k)} className={cn('-mb-px border-b-2 pb-2', status === k ? 'border-brand-500 text-white' : 'border-transparent text-white/60 hover:text-white')}>{k ? DEAL_STATUS[k] : 'All'} <span className="ml-1 tabular-nums text-white/60">{n}</span></Link>; })}
      </div>
      {rows.length === 0 ? <Card><Empty title="No deals here yet" sub="Add what you agreed with a client: the price, the deposit, the delivery date and the site." action={can(u.role, 'demos', 'full') && <QuickAdd kinds={['deal']} label="Add a deal" />} /></Card> : (
        <div className="grid items-start gap-4 md:grid-cols-2">{rows.map((d) => (
          <Card key={d.id} className="p-5">
            {d.company_id && <Link href={`/leads/${d.company_id}`} className="mb-2 block text-xs text-white/60 hover:text-blue-300"><bdi>{d.company}</bdi></Link>}
            <DealView d={d} full={full} edit={edit} pay={d.company_id && can(u.role, 'money', 'edit') && d.status !== 'lost' && (d.left ?? 1) > 0 ? <QuickAdd kinds={['payment']} companyId={d.company_id} label="Add payment" className="btn-ghost btn-sm" /> : undefined} />
          </Card>
        ))}</div>
      )}
    </>
  );
}
