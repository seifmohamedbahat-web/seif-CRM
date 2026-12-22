import Link from 'next/link';
import { look as sql } from '@/lib/db';
import { openPage } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { linksArePublic, publicUrl } from '@/lib/local';
import { moneySecret, SOURCES, waiting } from '@/lib/money-in';
import { getSettings } from '@/lib/settings';
import { Card, CardHead, Delta, Empty, PageHeader, Stat, Stats, Tag } from '@/components/ui';
import { Rows } from '@/components/charts';
import { RangePicker } from '@/components/range-picker';
import { MoneyBySource, Websites } from '@/components/source-card';
import { ArrivalButtons, EditPayment, RefreshIncome } from '@/components/money-ui';
import { bySource, income, syncEarnings } from '@/lib/income';
import { has } from '@/lib/env';
import { later } from '@/lib/later';
import { isWebsite, MONEY_FROM } from '@/lib/payments';
import { within } from '@/lib/period';
import { nice, rangeOf, type RangeQuery } from '@/lib/range';
import { dealStats, moneyStats } from '@/lib/stats';
import { QuickAdd } from '@/components/quick-add';
import { CheckWallets, CopyButton, PayMethods, RequestButtons } from '@/components/work-ui';
import { categoryLabel } from '@/lib/profit';
import { fmtDate, money, sums, TZ } from '@/lib/util';

export const metadata = { title: 'Finances' };
export const dynamic = 'force-dynamic';

const KIND: Record<string, string> = { deposit: 'Deposit', balance: 'Final payment', other: 'Other' };

export default async function Finances({ searchParams }: { searchParams: Promise<RangeQuery> }) {
  const u = await openPage('/finances');
  const full = can(u.role, 'money', 'full');
  const edit = can(u.role, 'money', 'edit');
  const range = rangeOf(await searchParams, 30);
  const { methods } = (await getSettings()).payments;
  // Commissions come from impact.com and Shopify Partner themselves. They count as money in, but there is nothing to edit.
  const [pays, m, all, d, [t], requests, expenses, arrivals] = await Promise.all([
    sql`select i.id, i.source, i.amount::float amount, i.currency, i.at, i.label, i.method, c.id cid, c.name, p.kind, p.note, p.project_id, p.company_id, g.name deal, to_char(i.at at time zone ${TZ}, 'YYYY-MM-DD') as day,
        (select json_agg(json_build_object('id', x.id, 'name', x.name)) from client_projects x where x.company_id = p.company_id) deals
      from ${income()} i left join companies c on c.id = i.company_id left join payments p on p.id::text = i.id left join client_projects g on g.id = p.project_id where ${within('i.at', range)} order by i.at desc limit ${full ? 200 : 20}`,
    full ? moneyStats(range) : null, full ? bySource({ from: null, to: null }) : null, full ? dealStats(range) : null,
    full ? sql`select (select json_agg(x) from (select currency, sum(amount)::float total from payment_requests where status in ('open','submitted') group by 1) x) waiting` : [],
    full ? sql`select r.*, c.name from payment_requests r left join companies c on c.id = r.company_id where r.status in ('open','submitted') order by (r.status = 'submitted') desc, r.created_at desc` : [],
    full ? sql`select * from expenses order by spent_at desc limit 5` : [], full ? waiting() : [],
  ]);
  if (full) await later(async () => { await syncEarnings(); });
  const off = [...(has('IMPACT_ACCOUNT_SID', 'IMPACT_AUTH_TOKEN') ? [] : ['shopify_affiliate']), ...(has('SHOPIFY_PARTNER_ID', 'SHOPIFY_PARTNER_TOKEN') ? [] : ['shopify_partner'])];
  const than = range.prev ? `${nice(range.prev.from)} to ${nice(range.prev.to)}` : undefined;
  return (
    <>
      <PageHeader title="Finances" sub={full ? 'Money in from every source, money out, and what clients still owe you.' : 'Record payments you collected. Amounts are visible to the owner only.'}
        actions={edit && <>{full && <a href="#methods" className="btn-ghost btn-sm">Bank accounts and payment methods</a>}<QuickAdd kinds={['payment']} label="Record a payment" /></>} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><RangePicker range={range} />{full && <RefreshIncome />}</div>
      {full && m && all && d && (
        <>
          <Stats className="mb-4">
            <Stat label="Money in" value={money(Math.round(m.total))} delta={<Delta now={m.total} before={range.prev && m.before} than={than} />} hint={`${m.count} ${m.count === 1 ? 'payment' : 'payments'}, ${money(m.average)} on average`} />
            <Stat label="Money out" value={money(Math.round(m.spent))} delta={<Delta now={m.spent} before={range.prev && m.spentBefore} than={than} good="down" />} hint={<Link href="/expenses" className="hover:text-white">Expenses and profit</Link>} />
            <Stat label="Profit" value={money(Math.round(m.profit))} tone={m.profit < 0 ? 'warn' : 'default'} hint={m.margin === null ? 'Nothing came in yet' : `${m.margin}% of the money in`} />
            <Stat label="Clients still owe you" value={sums(d.left, '0 EGP')} hint={t?.waiting ? `${sums(t.waiting)} in open payment links` : 'From your deals'} />
          </Stats>
          <div className="mb-4"><MoneyBySource m={m} all={all} label={range.label} than={than} off={off} /></div>
          <div className="mb-4"><Websites range={range} m={m} all={all} than={than} /></div>
          <div className="mb-4 grid gap-4 lg:grid-cols-3">
            <Card><CardHead title="Best clients" sub={`${range.label}, in EGP`} /><div className="p-5"><Rows format="egp" rows={m.clients.slice(0, 6).map((c) => ({ name: c.name, value: c.total, href: `/leads/${c.id}` }))} /></div></Card>
            <Card><CardHead title="How they paid you" sub={`${range.label}, in EGP`} /><div className="p-5"><Rows format="egp" rows={m.methods.slice(0, 6).map((x) => ({ name: x.name, value: x.total }))} /></div></Card>
            <Card><CardHead title="Where money went" sub={`${range.label}, in EGP`} /><div className="p-5"><Rows format="egp" rows={m.categories.slice(0, 6).map((x) => ({ name: categoryLabel(x.name), value: x.total }))} /></div></Card>
          </div>
          <Card className="mb-4">
            <CardHead title="Money that arrived" sub="Seen on your crypto addresses and in messages from your phone. It counts as income after you add it." right={methods.some((m) => m.type === 'crypto') ? <CheckWallets /> : undefined} />
            {arrivals.length === 0 ? <Empty title="Nothing new" sub={methods.length ? undefined : 'Add your crypto address below, and set up the phone messages.'} /> : (
              <ul className="divide-y divide-line">{arrivals.map((m) => (
                <li key={m.id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div className="text-sm font-medium tabular-nums">{Number(m.amount)} {m.currency} <span className="font-normal text-white/60">{SOURCES[m.source] ?? m.source}</span></div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-white/60"><span>{fmtDate(m.arrived_at)}</span>{m.sender && <span className="break-all" dir="ltr">from {m.sender}</span>}{m.request_id && <Tag tone="green">Fits: {m.request_title}{m.request_client ? ` (${m.request_client})` : ''}</Tag>}</div>
                  </div>
                  <ArrivalButtons id={m.id} request={m.request_id ? { id: m.request_id, title: m.request_title } : null} />
                </li>
              ))}</ul>
            )}
            <details className="border-t border-line px-5 py-4 text-sm">
              <summary className="cursor-pointer text-white/70">Vodafone Cash, InstaPay and Telda: set up your phone once</summary>
              <div className="mt-3 max-w-2xl space-y-3 text-xs leading-relaxed text-white/70">
                <p>These apps have no sign-in for other programs, so the CRM reads the message they send you when money arrives. Codes, adverts and money going out are thrown away and never saved.</p>
                {linksArePublic() ? <>
                  <div className="flex flex-wrap items-center gap-2"><code className="min-w-0 break-all font-mono text-brand-400" dir="ltr">{publicUrl()}/api/webhooks/money</code><CopyButton text={`${publicUrl()}/api/webhooks/money?secret=${moneySecret()}`}>Copy private address</CopyButton></div>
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
              <ul className="divide-y divide-line">{requests.map((r) => (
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
        <CardHead title="Payments received" sub={range.label} />
        {pays.length === 0 ? <Empty title="No payments in these dates" /> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[720px]"><thead><tr className="border-b border-line"><th className="th">Date</th><th className="th">Source</th><th className="th">From</th>{full && <th className="th text-right">Amount</th>}<th className="th">Paid with</th><th className="th">Note</th>{full && <th className="th" aria-label="Actions" />}</tr></thead>
            <tbody className="divide-y divide-line">{pays.map((p) => <tr key={p.id}>
              <td className="td whitespace-nowrap text-xs text-white/60">{fmtDate(p.at)}</td><td className="td whitespace-nowrap">{MONEY_FROM[p.source as keyof typeof MONEY_FROM]}<div className="text-xs text-white/60">{isWebsite(p.source) && p.kind ? KIND[p.kind] : ''}</div></td>
              <td className="td">{p.cid ? <Link href={`/leads/${p.cid}`} className="font-medium hover:text-brand-400">{p.name}</Link> : <span dir="auto">{p.kind ? '—' : p.label ?? '—'}</span>}{p.deal && <div dir="auto" className="text-xs text-white/60">{p.deal}</div>}</td>
              {full && <td className="td whitespace-nowrap text-right font-medium tabular-nums">{money(p.amount, p.currency)}</td>}<td className="td">{p.method ?? '—'}</td><td dir="auto" className="td max-w-[220px] truncate text-xs text-white/60" title={p.note ?? undefined}>{p.note}</td>
              {full && <td className="td text-right">{p.kind ? <EditPayment p={{ id: p.id, amount: p.amount, currency: p.currency, source: p.source, kind: p.kind, method: p.method, note: p.note, day: p.day, project_id: p.project_id }} deals={p.deals ?? []} /> : <span className="text-xs text-white/45">By itself</span>}</td>}
            </tr>)}</tbody></table></div>
        )}
      </Card>
      {full && (
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
          <Card>
            <CardHead title="Expenses" sub="The latest five" right={<Link href="/expenses" className="btn-ghost btn-sm">All expenses and profit</Link>} />
            {expenses.length === 0 ? <Empty title="No expenses yet" /> : <ul className="divide-y divide-line">{expenses.map((e) => <li key={e.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm"><div className="min-w-0"><div dir="auto" className="truncate">{e.title}</div><div className="text-xs text-white/60">{categoryLabel(e.category)}, {fmtDate(e.spent_at)}</div></div><span className="shrink-0 tabular-nums">{money(e.amount, e.currency)}</span></li>)}</ul>}
          </Card>
          <div id="methods" className="scroll-mt-20"><Card><CardHead title="How clients pay you" sub="Shown on your payment links. The CRM never logs in to these accounts." /><PayMethods initial={methods} /></Card></div>
        </div>
      )}
    </>
  );
}
