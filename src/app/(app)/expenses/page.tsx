import { look as sql } from '@/lib/db';
import { openPage } from '@/lib/auth';
import { profitIn } from '@/lib/money';
import { SERIES } from '@/lib/palette';
import { within } from '@/lib/period';
import { nice, rangeOf, type RangeQuery } from '@/lib/range';
import { moneyStats } from '@/lib/stats';
import { categoryLabel, type Statement } from '@/lib/profit';
import { addExpenseAction } from '@/actions/work';
import { ActionForm } from '@/components/action';
import { monthlyCost, projectProfits, subscriptions } from '@/lib/costs';
import { ExpenseFields, ExpenseRow, RatesForm, Subscriptions, type Expense, type ProjectChoice } from '@/components/expense-ui';
import { ProjectProfits } from '@/components/project-profit';
import { Columns } from '@/components/charts';
import { RangePicker } from '@/components/range-picker';
import { Card, CardHead, Delta, Empty, PageHeader, Stat, Stats } from '@/components/ui';
import { money, sums, TZ } from '@/lib/util';

export const metadata = { title: 'Expenses' };
export const dynamic = 'force-dynamic';

export default async function Expenses({ searchParams }: { searchParams: Promise<RangeQuery> }) {
  await openPage('/expenses');
  const range = rangeOf(await searchParams, 'month'), label = range.label.toLowerCase();
  const [p, m, rows, cats, mine, projects, deals, subs, monthly] = await Promise.all([
    profitIn(range), moneyStats(range),
    sql`select id, title, category, amount::text amount, currency, note, direct, project_id, (select name from client_projects where id = project_id) project, to_char(spent_at at time zone ${TZ}, 'YYYY-MM-DD') as day from expenses where ${within('spent_at', range)} order by spent_at desc limit 300`,
    sql`select category, currency, sum(amount)::float total from expenses where ${within('spent_at', range)} group by 1, 2`,
    sql`select category from expenses group by 1 order by count(*) desc limit 40`,
    projectProfits(range), sql`select p.id, p.name, c.name company, p.price::float price, p.currency from client_projects p left join companies c on c.id = p.company_id where p.status <> 'lost' order by p.created_at desc limit 200`, subscriptions(), monthlyCost(),
  ]);
  const choices = deals.map((d) => ({ ...d, cost: projects.find((x) => x.id === d.id)?.allCost ?? 0 })) as unknown as ProjectChoice[];
  const list = rows as unknown as Expense[], names = [...new Set(mine.map((m) => categoryLabel(m.category)))];
  const by = new Map<string, { currency: string; total: number }[]>();
  for (const c of cats) { const k = categoryLabel(c.category), have = by.get(k) ?? [], same = have.find((x) => x.currency === c.currency); if (same) same.total += c.total; else have.push({ currency: c.currency, total: c.total }); by.set(k, have); }
  const worth = (x: { currency: string; total: number }[]) => x.reduce((n, y) => n + y.total * (y.currency === 'EGP' ? 1 : p.rates[y.currency] || 1), 0);
  const foreign = p.each.map((s) => s.currency).filter((c) => c !== 'EGP');
  return (
    <>
      <PageHeader title="Expenses" sub="Write down what you spend. Together with the payments in Finances it gives your gross and net profit." />
      <div className="mb-4"><RangePicker range={range} /></div>
      <Stats className="mb-4">
        <Stat label="Money out" value={money(Math.round(m.spent))} delta={<Delta now={m.spent} before={range.prev && m.spentBefore} good="down" than={range.prev ? `${nice(range.prev.from)} to ${nice(range.prev.to)}` : undefined} />} hint={`${rows.length} ${rows.length === 1 ? 'expense' : 'expenses'}`} />
        <Stat label="Biggest part" value={m.categories[0] ? categoryLabel(m.categories[0].name) : '—'} hint={m.categories[0] && m.spent ? `${Math.round((m.categories[0].total / m.spent) * 100)}% of the money out` : undefined} />
        <Stat label="Net profit" value={money(Math.round(m.profit))} tone={m.profit < 0 ? 'warn' : 'default'} hint={`${money(Math.round(m.total))} came in`} />
        <Stat label="You keep" value={m.margin === null ? '—' : `${m.margin}%`} hint="Of the money in" />
      </Stats>
      <Card className="mb-4"><CardHead title="Money out" sub={`${range.label}, in EGP`} /><div className="p-5"><Columns label="Money out over time" format="egp" height={120} points={m.points.map((x) => ({ key: x.key, label: x.label, values: { spent: x.spent } }))} series={[{ key: 'spent', name: 'Money out', color: SERIES[1] }]} /></div></Card>
      <Card className="mb-4">
        <CardHead title="Profit" sub={range.label} />
        {!p.each.length ? <Empty title="Nothing in or out in this period" sub="Payments come from Finances. Add your first expense below." /> : (
          <div className="space-y-5 p-5">
            {p.total && p.each.length > 1 && <Profit s={p.total} title="Everything in EGP" />}
            {p.each.map((s) => <Profit key={s.currency} s={s} title={p.each.length > 1 ? `Only ${s.currency}` : undefined} />)}
            {!!foreign.length && <div className="border-t border-line pt-4"><p className="mb-3 text-xs text-white/60">{p.date ? `The rates of ${nice(p.date)} are used by themselves. Type your own to use that instead, or empty the box to go back.` : 'Type today’s rate to see everything as one number in EGP'}</p><RatesForm currencies={foreign} own={Object.fromEntries(p.own.map((c) => [c, p.rates[c]]))} auto={p.rates} /></div>}
          </div>
        )}
      </Card>
      <div className="mb-4"><ProjectProfits list={projects} label={range.label} /></div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <Card><CardHead title="Add an expense" /><div className="p-5"><ActionForm action={addExpenseAction} className="grid gap-4 sm:grid-cols-2"><ExpenseFields mine={names} projects={choices} /><button className="btn-primary sm:col-span-2">Add expense</button></ActionForm></div></Card>
        <div className="space-y-4">
          <div id="subscriptions" className="scroll-mt-20"><Card><CardHead title="Subscriptions" sub={subs.some((x) => x.active) ? `${money(monthly)} a month. Seifo reminds you 7 days before each one` : 'What you pay every month or year. Seifo reminds you 7 days before'} /><Subscriptions list={subs} /></Card></div>
          {by.size > 0 && <Card><CardHead title="Where it went" /><ul className="divide-y divide-line">{[...by].sort((a, b) => worth(b[1]) - worth(a[1])).map(([k, v]) => <li key={k} className="flex justify-between gap-3 px-5 py-2.5 text-sm"><span dir="auto" className="min-w-0 truncate">{k}</span><span className="shrink-0 tabular-nums">{sums(v)}</span></li>)}</ul></Card>}
          <Card>
            <CardHead title="Expenses" sub={range.label} />
            {list.length ? <ul className="divide-y divide-line">{list.map((e) => <ExpenseRow key={e.id} e={e} amount={money(e.amount, e.currency)} mine={names} projects={choices} />)}</ul> : <Empty title={`No expenses: ${label}`} />}
          </Card>
        </div>
      </div>
    </>
  );
}

function Profit({ s, title }: { s: Statement; title?: string }) {
  const row = (name: string, n: number, o: { bold?: boolean; minus?: boolean; margin?: number | null } = {}) => (
    <div className={`flex items-baseline justify-between gap-4 py-2 ${o.bold ? 'border-t border-line2 font-semibold' : 'text-white/75'}`}>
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
