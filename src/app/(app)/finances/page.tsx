import Link from 'next/link';
import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { linksArePublic, publicUrl } from '@/lib/local';
import { moneySecret, SOURCES, waiting } from '@/lib/money-in';
import { getSettings } from '@/lib/settings';
import { Card, CardHead, Empty, PageHeader, Stat, Tag } from '@/components/ui';
import { QuickAdd } from '@/components/quick-add';
import { ArrivalButtons, CheckWallets, CopyButton, PayMethods, RequestButtons } from '@/components/work-ui';
import { categoryLabel } from '@/lib/profit';
import { fmtDate, money, sums } from '@/lib/util';

export const metadata = { title: 'Finances' };
export const dynamic = 'force-dynamic';

const KIND: Record<string, string> = { deposit: 'Deposit', balance: 'Final payment', other: 'Other' };

export default async function Finances() {
  const u = await pageAccess('money', 'view');
  const full = can(u.role, 'money', 'full');
  const edit = can(u.role, 'money', 'edit');
  const pays = await sql`select p.*, c.name from payments p left join companies c on c.id = p.company_id order by p.paid_at desc limit ${full ? 100 : 20}`;
  const [t] = full ? await sql`select
    (select json_agg(x) from (select currency, sum(amount)::float total from payments where paid_at > now() - interval '30 days' group by 1) x) in30,
    (select json_agg(x) from (select currency, sum(amount)::float total from expenses where spent_at > now() - interval '30 days' group by 1) x) out30,
    (select json_agg(x) from (select currency, sum(amount)::float total from payments group by 1) x) in_all,
    (select json_agg(x) from (select currency, sum(amount)::float total from payment_requests where status in ('open','submitted') group by 1) x) waiting` : [];
  const requests = full ? await sql`select r.*, c.name from payment_requests r left join companies c on c.id = r.company_id where r.status in ('open','submitted') order by (r.status = 'submitted') desc, r.created_at desc` : [];
  const expenses = full ? await sql`select * from expenses order by spent_at desc limit 5` : [];
  const arrivals = full ? await waiting() : [];
  const { methods } = (await getSettings()).payments;
  return (
    <>
      <PageHeader title="Finances" sub={full ? 'Money in, money out and what clients still owe you.' : 'Record payments you collected. Amounts are visible to the owner only.'}
        actions={edit && <QuickAdd kinds={['payment']} label="Record a payment" />} />
      {full && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="In, last 30 days" value={sums(t.in30, '0 EGP')} /><Stat label="Out, last 30 days" value={sums(t.out30, '0 EGP')} />
            <Stat label="Waiting to be paid" value={sums(t.waiting, '0 EGP')} /><Stat label="In, all time" value={sums(t.in_all, '0 EGP')} />
          </div>
          <Card className="mb-4">
            <CardHead title="Money that arrived" sub="Seen on your crypto addresses and in messages from your phone. It counts as income after you add it." right={methods.some((m) => m.type === 'crypto') ? <CheckWallets /> : undefined} />
            {arrivals.length === 0 ? <Empty title="Nothing new" sub={methods.length ? undefined : 'Add your crypto address below, and set up the phone messages.'} /> : (
              <ul className="divide-y divide-white/[0.06]">{arrivals.map((m) => (
                <li key={m.id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div className="text-sm font-medium tabular-nums">{Number(m.amount)} {m.currency} <span className="font-normal text-white/60">{SOURCES[m.source] ?? m.source}</span></div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-white/60"><span>{fmtDate(m.arrived_at)}</span>{m.sender && <span className="break-all" dir="ltr">from {m.sender}</span>}{m.request_id && <Tag tone="green">Fits: {m.request_title}{m.request_client ? ` (${m.request_client})` : ''}</Tag>}</div>
                  </div>
                  <ArrivalButtons id={m.id} request={m.request_id ? { id: m.request_id, title: m.request_title } : null} />
                </li>
              ))}</ul>
            )}
            <details className="border-t border-white/[0.07] px-5 py-4 text-sm">
              <summary className="cursor-pointer text-white/70">Vodafone Cash, InstaPay and Telda: set up your phone once</summary>
              <div className="mt-3 max-w-2xl space-y-3 text-xs leading-relaxed text-white/70">
                <p>These apps have no sign-in for other programs, so the CRM reads the message they send you when money arrives. Codes, adverts and money going out are thrown away and never saved.</p>
                {linksArePublic() ? <>
                  <div className="flex flex-wrap items-center gap-2"><code className="min-w-0 break-all font-mono text-blue-200" dir="ltr">{publicUrl()}/api/webhooks/money</code><CopyButton text={`${publicUrl()}/api/webhooks/money?secret=${moneySecret()}`}>Copy private address</CopyButton></div>
                  <p>iPhone: Shortcuts → Automation → Message → contains &quot;جنيه&quot; → Run Immediately → Get Contents of URL: paste the address, Method POST, Request Body JSON, add a text field named text with the message.</p>
                  <p>Android: in an app that forwards SMS or notifications to a web address, paste the same address and send the message as text. Choose only Vodafone Cash, InstaPay, Telda and your bank as senders.</p>
                  <p>Keep the address private: anyone who has it can add entries here. They still cannot count as income without you.</p>
                </> : <p>Your phone can only reach the CRM when it is online. Run <code className="font-mono">npm run online</code> first, then the address and the steps appear here.</p>}
              </div>
            </details>
          </Card>
          <Card className="mb-4">
            <CardHead title="Payment links" sub="Send a link to a client. They pay you directly, then you confirm the money arrived." right={<QuickAdd kinds={['request']} label="New link" className="btn-ghost btn-sm" />} />
            {requests.length === 0 ? <Empty title="No open payment links" sub={methods.length ? undefined : 'Add a payment method below first.'} /> : (
              <ul className="divide-y divide-white/[0.06]">{requests.map((r) => (
                <li key={r.id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div dir="auto" className="text-sm font-medium">{r.title} <span className="tabular-nums">{money(r.amount, r.currency)}</span></div>
                    <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-white/60">{r.name && <span>{r.name}</span>}{r.status === 'submitted' ? <Tag tone="amber">Client says paid with {r.payer_method}, reference: {r.payer_ref}</Tag> : <Tag>Waiting for the client</Tag>}</div>
                  </div>
                  <RequestButtons id={r.id} url={`${publicUrl()}/pay/${r.token}`} />
                </li>
              ))}</ul>
            )}
          </Card>
        </>
      )}
      <Card>
        <CardHead title="Payments received" />
        {pays.length === 0 ? <Empty title="No payments yet" /> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[600px]"><thead><tr className="border-b border-white/[0.07]"><th className="th">Client</th><th className="th">Type</th>{full && <th className="th text-right">Amount</th>}<th className="th">Method</th><th className="th">Date</th><th className="th">Note</th></tr></thead>
            <tbody className="divide-y divide-white/[0.05]">{pays.map((p) => <tr key={p.id}><td className="td">{p.company_id ? <Link href={`/leads/${p.company_id}`} className="font-medium hover:text-blue-300">{p.name}</Link> : '—'}</td><td className="td">{KIND[p.kind]}</td>{full && <td className="td whitespace-nowrap text-right tabular-nums">{money(p.amount, p.currency)}</td>}<td className="td">{p.method ?? '—'}</td><td className="td whitespace-nowrap text-xs text-white/60">{fmtDate(p.paid_at)}</td><td className="td max-w-[220px] truncate text-xs text-white/60">{p.note}</td></tr>)}</tbody></table></div>
        )}
      </Card>
      {full && (
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
          <Card>
            <CardHead title="Expenses" sub="The latest five" right={<Link href="/expenses" className="btn-ghost btn-sm">All expenses and profit</Link>} />
            {expenses.length === 0 ? <Empty title="No expenses yet" /> : <ul className="divide-y divide-white/[0.06]">{expenses.map((e) => <li key={e.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm"><div className="min-w-0"><div dir="auto" className="truncate">{e.title}</div><div className="text-xs text-white/60">{categoryLabel(e.category)}, {fmtDate(e.spent_at)}</div></div><span className="shrink-0 tabular-nums">{money(e.amount, e.currency)}</span></li>)}</ul>}
          </Card>
          <Card><CardHead title="How clients pay you" sub="Shown on your payment links. The CRM never logs in to these accounts." /><PayMethods initial={methods} /></Card>
        </div>
      )}
    </>
  );
}
