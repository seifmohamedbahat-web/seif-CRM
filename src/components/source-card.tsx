import Link from 'next/link';
import { Card, CardHead, Delta } from './ui';
import { Columns, Split } from './charts';
import { MONEY_SERIES } from '@/lib/palette';
import type { bySource } from '@/lib/income';
import { dealStats, type moneyStats } from '@/lib/stats';
import type { Range } from '@/lib/range';
import { inPounds } from '@/lib/fx';
import { money, sums } from '@/lib/util';

type Money = Awaited<ReturnType<typeof moneyStats>>;
type Sources = Awaited<ReturnType<typeof bySource>>;

/** Which source brings how much. All of them are always there, so a quiet one is seen too. */
export function MoneyBySource({ m, all, label, than, off = [], right, chart = true }: { m: Money; /** Since the beginning. */ all: Sources; label: string; than?: string; /** Sources whose service is not connected. */ off?: string[]; right?: React.ReactNode; chart?: boolean }) {
  const ever = (k: string) => all.rows.filter((r) => r.source === k).reduce((n, r) => n + (inPounds(r.total, r.currency, m.rates) ?? 0), 0);
  const rows = MONEY_SERIES.map((s) => ({ ...s, now: m.sources.find((x) => x.source === s.key), ever: ever(s.key), pending: all.pending.filter((p) => p.source === s.key) })).filter((s) => s.key !== 'other' || s.now || s.ever);
  return (
    <Card>
      <CardHead title="Money by source" sub={`${label}, in EGP${m.date ? ` at the rates of ${m.date}` : ''}`} right={right} />
      <div className="space-y-5 p-5">
        <Split label="Money by source" parts={rows.map((r) => ({ name: r.name, color: r.color, value: r.now?.total ?? 0 }))} />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-white/55"><th className="pb-2 font-medium">Source</th><th className="pb-2 text-right font-medium">Money in</th><th className="hidden pb-2 text-right font-medium sm:table-cell">Share</th><th className="hidden pb-2 text-right font-medium sm:table-cell">Payments</th><th className="pb-2 text-right font-medium">All time</th></tr></thead>
            <tbody className="divide-y divide-line">{rows.map((r) => (
              <tr key={r.key}>
                <td className="py-2.5 pr-3"><span className="flex items-center gap-2.5"><span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: r.color }} />{r.name}</span>
                  {off.includes(r.key) && <Link href="/settings/connectors" className="ml-5 text-xs text-brand-400 hover:underline">Connect it to fill this by itself</Link>}
                  {r.pending.length > 0 && <span className="ml-5 block text-xs text-white/60">Not approved yet: {sums(r.pending)}</span>}</td>
                <td className="py-2.5 pl-3 text-right tabular-nums"><div className="font-semibold">{money(Math.round(r.now?.total ?? 0))}</div><Delta now={r.now?.total ?? 0} before={r.now?.before} than={than} /></td>
                <td className="hidden py-2.5 pl-3 text-right tabular-nums text-white/70 sm:table-cell">{r.now?.share ?? 0}%</td>
                <td className="hidden py-2.5 pl-3 text-right tabular-nums text-white/70 sm:table-cell">{r.now?.count ?? 0}</td>
                <td className="py-2.5 pl-3 text-right tabular-nums text-white/70">{money(Math.round(r.ever))}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {chart && <Columns label="Money in over time" format="egp" points={m.points} series={rows.map(({ key, name, color }) => ({ key, name, color }))} />}
        {m.missing.length > 0 && <p className="text-xs text-amber-300">Not counted, because the rate is unknown: {m.missing.join(', ')}. Type it in <Link href="/expenses" className="underline">Expenses</Link>.</p>}
      </div>
    </Card>
  );
}

/** The two kinds of websites next to each other: what came in, what was sold and what is still owed. */
export async function Websites({ range, m, all, than }: { range: Range; m: Money; all: Sources; than?: string }) {
  const kinds = await Promise.all((['shopify', 'custom'] as const).map(async (kind) => ({ kind, d: await dealStats(range, kind), s: MONEY_SERIES.find((x) => x.key === `website_${kind}`)! })));
  return (
    <Card>
      <CardHead title="Websites" sub={`${range.label}. Shopify and custom code, side by side`} right={<Link href="/projects" className="btn-ghost btn-sm">Deals</Link>} />
      <div className="grid divide-y divide-line md:grid-cols-2 md:divide-x md:divide-y-0">{kinds.map(({ kind, d, s }) => {
        const now = m.sources.find((x) => x.source === s.key), ever = all.rows.filter((r) => r.source === s.key).reduce((n, r) => n + (inPounds(r.total, r.currency, m.rates) ?? 0), 0);
        const facts: [string, string][] = [['All time', money(Math.round(ever))], ['Sold', `${d.won}${d.winRate === null ? '' : `, ${d.winRate}% said yes`}`], ['Average price', sums(d.average)], ['In progress', `${d.active}${d.late ? `, ${d.late} late` : ''}`], ['Offers waiting', String(d.offers)], ['Still to be paid', sums(d.left, '0 EGP')]];
        return (
          <section key={kind} className="p-5">
            <h3 className="flex items-center gap-2.5 text-sm font-semibold"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: s.color }} />{s.name}</h3>
            <div className="mt-2 flex items-baseline gap-2.5"><span className="text-2xl font-semibold tabular-nums">{money(Math.round(now?.total ?? 0))}</span><Delta now={now?.total ?? 0} before={now?.before} than={than} /></div>
            <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">{facts.map(([k, v]) => <div key={k}><dt className="text-xs text-white/60">{k}</dt><dd className="mt-0.5 tabular-nums">{v}</dd></div>)}</dl>
          </section>
        );
      })}</div>
    </Card>
  );
}
