import Link from 'next/link';
import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { Card, CardHead, Empty, PageHeader, Pill, Stat } from '@/components/ui';
import { ActionForm } from '@/components/action';
import { logPaymentAction } from '@/actions/crm';
import { fmtDate, money } from '@/lib/util';

export const metadata = { title: 'Money' };
export const dynamic = 'force-dynamic';

export default async function Money() {
  const u = await pageAccess('money', 'view');
  const full = can(u.role, 'money', 'full');
  const [pays, leads, [t]] = await Promise.all([
    sql`select p.*, c.name from payments p left join companies c on c.id = p.company_id order by p.paid_at desc limit ${full ? 80 : 20}`,
    sql`select id, name from companies where status not in ('lost','unsubscribed') order by updated_at desc limit 200`,
    sql`select coalesce(sum(amount) filter (where kind = 'deposit'), 0)::int deposits, coalesce(sum(amount) filter (where kind = 'balance'), 0)::int balances, coalesce(sum(amount) filter (where paid_at > now() - interval '30 days'), 0)::int m30 from payments where currency = 'EGP'`,
  ]);
  return (
    <>
      <PageHeader eyebrow="Sales" title="Deposits &" accent="payments." sub={full ? 'Everything you got paid, per lead.' : 'Log deposits you collected. Totals are owner-only.'} />
      {full && <div className="mb-4 grid gap-3 sm:grid-cols-3"><Stat label="Deposits (EGP)" value={t.deposits.toLocaleString()} /><Stat label="Final balances (EGP)" value={t.balances.toLocaleString()} /><Stat label="Last 30 days (EGP)" value={t.m30.toLocaleString()} tone="good" /></div>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHead title="Payments" />
          {pays.length === 0 ? <Empty title="No payments yet" sub="Log the first deposit — it also moves the lead to “deposit paid”." /> : (
            <div className="overflow-x-auto"><table className="w-full min-w-[520px]"><thead><tr className="border-b border-white/[0.07]"><th className="th">Lead</th><th className="th">Type</th>{full && <th className="th text-right">Amount</th>}<th className="th">Date</th><th className="th">By</th></tr></thead>
              <tbody className="divide-y divide-white/[0.05]">{pays.map((p) => <tr key={p.id}><td className="td">{p.company_id ? <Link href={`/leads/${p.company_id}`} className="font-semibold hover:text-blue-300">{p.name}</Link> : '—'}</td><td className="td"><Pill tone={p.kind === 'balance' ? 'green' : 'blue'}>{p.kind}</Pill></td>{full && <td className="td text-right font-mono tabular-nums">{money(p.amount, p.currency)}</td>}<td className="td text-xs text-white/45">{fmtDate(p.paid_at)}</td><td className="td text-xs text-white/45">{p.logged_by}</td></tr>)}</tbody></table></div>
          )}
        </Card>
        <Card>
          <CardHead title="Log payment" />
          <ActionForm action={logPaymentAction} className="space-y-3 p-5">
            <select name="company_id" className="field" required defaultValue=""><option value="" disabled>Choose lead…</option>{leads.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
            <div className="grid grid-cols-[1fr_92px] gap-2"><input className="field" type="number" min="1" step="any" name="amount" placeholder="Amount" required /><select className="field" name="currency"><option>EGP</option><option>USD</option><option>SAR</option><option>AED</option><option>EUR</option></select></div>
            <select name="kind" className="field"><option value="deposit">Deposit</option><option value="balance">Final balance</option><option value="other">Other</option></select>
            <input name="note" className="field" placeholder="Note (optional)" />
            <button className="btn-primary w-full">Log payment</button>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
