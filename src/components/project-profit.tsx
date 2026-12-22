import Link from 'next/link';
import type { ProjectProfit } from '@/lib/costs';
import { SITE_KINDS } from '@/lib/payments';
import { Card, CardHead, Empty } from './ui';
import { money } from '@/lib/util';

/** Every project with the price you closed it at, what it cost and what stays for you. */
export function ProjectProfits({ list, label }: { list: ProjectProfit[]; label: string }) {
  const sum = (f: (p: ProjectProfit) => number | null) => money(list.reduce((n, p) => n + (f(p) ?? 0), 0));
  return (
    <Card>
      <CardHead title="Profit of each project" sub={`In EGP. The costs column is ${label.toLowerCase()}, everything else is the whole project`} right={<Link href="/projects" className="btn-ghost btn-sm">Deals</Link>} />
      {!list.length ? <Empty title="No projects yet" sub="Add a deal, or choose New project when you write down a project cost." /> : (
        <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-sm">
          <thead><tr>{['Project', 'Closed at', 'Paid so far', 'Costs', 'All costs', 'Final net profit'].map((h, i) => <th key={h} className={`th ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
          <tbody>{list.map((p) => (
            <tr key={p.id} className="border-t border-line">
              <td className="px-4 py-3"><div dir="auto">{p.company_id ? <Link className="hover:underline" href={`/leads/${p.company_id}`}>{p.name}</Link> : p.name}</div><div dir="auto" className="text-xs text-white/60">{SITE_KINDS[p.kind]}{p.company && `, ${p.company}`}</div></td>
              {[p.price, p.paid, p.cost, p.allCost].map((n, i) => <td key={i} className="px-4 py-3 text-right tabular-nums">{n === null ? 'No price' : money(n)}</td>)}
              <td className={`px-4 py-3 text-right font-semibold tabular-nums ${(p.final ?? p.soFar) < 0 ? 'text-red-300' : 'text-emerald-300'}`}>{money(p.final ?? p.soFar)}</td>
            </tr>
          ))}</tbody>
          <tfoot><tr className="border-t border-line2 font-semibold"><td className="px-4 py-3">Together</td>{[sum((p) => p.price), sum((p) => p.paid), sum((p) => p.cost), sum((p) => p.allCost), sum((p) => p.final ?? p.soFar)].map((n, i) => <td key={i} className="px-4 py-3 text-right tabular-nums">{n}</td>)}</tr></tfoot>
        </table></div>
      )}
    </Card>
  );
}
