import Link from 'next/link';
import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { PERIOD, profit, thisMonth } from '@/lib/money';
import { categoryLabel, type Statement } from '@/lib/profit';
import { addExpenseAction } from '@/actions/work';
import { ActionForm } from '@/components/action';
import { ExpenseFields, ExpenseRow, RatesForm, type Expense } from '@/components/expense-ui';
import { Card, CardHead, Empty, PageHeader } from '@/components/ui';
import { money, sums, TZ } from '@/lib/util';

export const metadata = { title: 'Expenses' };
export const dynamic = 'force-dynamic';

const shift = (m: string, by: number) => { const d = new Date(`${m}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 7); };
const label = (p: string) => (p === 'all' ? 'All time' : p.length === 4 ? p : new Date(`${p}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }));

export default async function Expenses({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  await pageAccess('money', 'full');
  const now = thisMonth(), asked = (await searchParams).period ?? now, period = PERIOD.test(asked) ? asked : now;
  const like = period === 'all' ? '%' : `${period}%`;
  const [p, rows, cats, mine] = await Promise.all([
    profit(period),
    sql`select id, title, category, amount::text amount, currency, note, direct, to_char(spent_at at time zone ${TZ}, 'YYYY-MM-DD') as day from expenses where to_char(spent_at at time zone ${TZ}, 'YYYY-MM') like ${like} order by spent_at desc limit 300`,
    sql`select category, currency, sum(amount)::float total from expenses where to_char(spent_at at time zone ${TZ}, 'YYYY-MM') like ${like} group by 1, 2`,
    sql`select category from expenses group by 1 order by count(*) desc limit 40`,
  ]);
  const list = rows as unknown as Expense[], names = [...new Set(mine.map((m) => categoryLabel(m.category)))];
  const by = new Map<string, { currency: string; total: number }[]>();
  for (const c of cats) { const k = categoryLabel(c.category), have = by.get(k) ?? [], same = have.find((x) => x.currency === c.currency); if (same) same.total += c.total; else have.push({ currency: c.currency, total: c.total }); by.set(k, have); }
  const worth = (x: { currency: string; total: number }[]) => x.reduce((n, y) => n + y.total * (y.currency === 'EGP' ? 1 : p.rates[y.currency] || 1), 0);
  const foreign = p.each.map((s) => s.currency).filter((c) => c !== 'EGP');
  const month = period.length === 7 ? period : now;
  const tabs = [{ p: shift(month, -1), t: label(shift(month, -1)) }, { p: month, t: label(month) }, ...(month < now ? [{ p: shift(month, 1), t: label(shift(month, 1)) }] : []), { p: now.slice(0, 4), t: now.slice(0, 4) }, { p: 'all', t: 'All time' }];
  return (
    <>
      <PageHeader title="Expenses" sub="Write down what you spend. Together with the payments in Finances it gives your gross and net profit." />
      <nav aria-label="Period" className="mb-4 flex flex-wrap gap-2">{tabs.map((t) => <Link key={t.p} href={`/expenses?period=${t.p}`} aria-current={t.p === period ? 'page' : undefined} className={t.p === period ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'}>{t.t}</Link>)}</nav>
      <Card className="mb-4">
        <CardHead title={`Profit, ${label(period)}`} />
        {!p.each.length ? <Empty title="Nothing in or out in this period" sub="Payments come from Finances. Add your first expense below." /> : (
          <div className="space-y-5 p-5">
            {p.total && p.each.length > 1 && <Profit s={p.total} title="Everything in EGP, at your rates" />}
            {p.each.map((s) => <Profit key={s.currency} s={s} title={p.each.length > 1 ? `Only ${s.currency}` : undefined} />)}
            {!!foreign.length && <div className="border-t border-white/[0.07] pt-4"><p className="mb-3 text-xs text-white/60">{p.total && p.each.length > 1 ? 'Rates used to add the currencies together' : 'Type today’s rate to see everything as one number in EGP'}</p><RatesForm currencies={foreign} rates={p.rates} /></div>}
          </div>
        )}
      </Card>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <Card><CardHead title="Add an expense" /><div className="p-5"><ActionForm action={addExpenseAction} className="grid gap-4 sm:grid-cols-2"><ExpenseFields mine={names} /><button className="btn-primary sm:col-span-2">Add expense</button></ActionForm></div></Card>
        <div className="space-y-4">
          {by.size > 0 && <Card><CardHead title="Where it went" /><ul className="divide-y divide-white/[0.06]">{[...by].sort((a, b) => worth(b[1]) - worth(a[1])).map(([k, v]) => <li key={k} className="flex justify-between gap-3 px-5 py-2.5 text-sm"><span dir="auto" className="min-w-0 truncate">{k}</span><span className="shrink-0 tabular-nums">{sums(v)}</span></li>)}</ul></Card>}
          <Card>
            <CardHead title={`Expenses, ${label(period)}`} />
            {list.length ? <ul className="divide-y divide-white/[0.06]">{list.map((e) => <ExpenseRow key={e.id} e={e} amount={money(e.amount, e.currency)} mine={names} />)}</ul> : <Empty title="No expenses in this period" />}
          </Card>
        </div>
      </div>
    </>
  );
}

function Profit({ s, title }: { s: Statement; title?: string }) {
  const row = (name: string, n: number, o: { bold?: boolean; minus?: boolean; margin?: number | null } = {}) => (
    <div className={`flex items-baseline justify-between gap-4 py-2 ${o.bold ? 'border-t border-white/15 font-semibold' : 'text-white/75'}`}>
      <dt>{name}{o.margin != null && <span className="ml-2 text-xs font-normal text-white/55">{o.margin}% of money in</span>}</dt>
      <dd className={`tabular-nums ${o.bold ? (n < 0 ? 'text-red-300' : 'text-emerald-300') : ''}`}>{o.minus && n > 0 ? '−' : ''}{money(n, s.currency)}</dd>
    </div>
  );
  return (
    <section>
      {title && <h3 className="mb-1 text-xs text-white/55">{title}</h3>}
      <dl className="text-sm">{row('Money in', s.revenue)}{row('Project costs', s.direct, { minus: true })}{row('Gross profit', s.gross, { bold: true, margin: s.grossMargin })}{row('Running costs', s.running, { minus: true })}{row('Net profit', s.net, { bold: true, margin: s.netMargin })}</dl>
    </section>
  );
}
