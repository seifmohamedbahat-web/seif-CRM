import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ExternalLink } from 'lucide-react';
import { openPage } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { dealById, dealLinks } from '@/lib/deals';
import { DETAILS, DEAL_STATUS, DEAL_TONE } from '@/lib/deal-status';
import { invoices } from '@/lib/invoices';
import { look as sql } from '@/lib/db';
import { publicUrl } from '@/lib/local';
import { SITE_KINDS } from '@/lib/payments';
import { Card, CardHead, Tag } from '@/components/ui';
import { EditDeal } from '@/components/deal-ui';
import { NewInvoice } from '@/components/invoice-ui';
import { CopyButton } from '@/components/work-ui';
import { fmtDate, money } from '@/lib/util';

export const metadata = { title: 'Deal' };
export const dynamic = 'force-dynamic';

const Row = ({ k, v }: { k: string; v: React.ReactNode }) => <div className="flex gap-4 border-t border-line px-5 py-3 text-sm first:border-t-0"><dt className="w-40 shrink-0 text-white/60">{k}</dt><dd dir="auto" className="min-w-0 flex-1 whitespace-pre-wrap break-words">{v}</dd></div>;

/** One deal with everything about it: what was agreed, every link, the money and the invoices. */
export default async function Deal({ params }: { params: Promise<{ id: string }> }) {
  const u = await openPage('/projects'), { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await dealById(id, u.role === 'client_builder' ? u.id : undefined);
  if (!d) notFound();
  const full = can(u.role, 'money', 'full');
  const [bills, pays, companies, deals] = full ? await Promise.all([invoices().then((l) => l.filter((i) => i.project_id === id)), sql`select id, amount::float amount, currency, paid_at, method, kind, note from payments where project_id = ${id} order by paid_at desc`, sql`select id, name from companies order by updated_at desc limit 500`, sql`select id, name, company_id, ${d.company}::text client, currency, ${d.left}::float rest from client_projects where id = ${id}`]) : [[], [], [], []];
  const links = dealLinks(d), shown = Object.entries(DETAILS).filter(([k, x]) => d.details?.[k] && (!x.kind || x.kind === d.kind));
  return (
    <>
      <header className="mb-6">
        <Link href="/projects" className="text-xs text-white/60 hover:text-white">All deals</Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0"><h1 dir="auto" className="w-fit border-b-[3px] border-brand pb-1.5 text-2xl font-semibold tracking-tight">{d.name}</h1>
            <p className="mt-3 flex flex-wrap items-center gap-x-3 text-sm text-white/70"><span>{SITE_KINDS[d.kind]}</span><Tag tone={DEAL_TONE[d.status]}>{DEAL_STATUS[d.status]}</Tag>{d.company_id && <Link href={`/leads/${d.company_id}`} className="hover:text-brand-400"><bdi>{d.company}</bdi></Link>}</p></div>
          <div className="flex flex-wrap gap-2">{full && <NewInvoice label="Write an invoice" className="btn-primary btn-sm" companies={companies as never} deals={deals as never} deal={id} />}{full && <EditDeal d={d} label="Edit everything" />}</div>
        </div>
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-4">
          <Card><CardHead title="What was agreed" /><dl>
            {d.scope && <Row k="What is included" v={d.scope} />}
            {full && <Row k="Price" v={d.price ? money(d.price, d.currency) : 'Not set yet'} />}
            {full && !!d.deposit && <Row k="Deposit asked" v={money(d.deposit, d.currency)} />}
            {d.due && <Row k="Deliver by" v={<span className={d.late ? 'text-red-300' : ''}>{d.due}{d.late && ' (late)'}</span>} />}
            {d.delivered_at && <Row k="Delivered" v={fmtDate(d.delivered_at)} />}
            {d.lost_reason && <Row k="Lost because" v={d.lost_reason} />}
            {shown.map(([k, x]) => <Row key={k} k={x.label} v={d.details[k]} />)}
            {d.notes && <Row k="Notes" v={d.notes} />}
            <Row k="Added" v={fmtDate(d.created_at)} />
          </dl>{!d.scope && !shown.length && !d.notes && <p className="border-t border-line px-5 py-4 text-sm text-white/60">Nothing written yet. Press Edit everything and fill what you know: the store, the theme, the domain, what is included.</p>}</Card>
          {full && <Card><CardHead title="Invoices" right={<span className="text-xs text-white/60">{bills.length}</span>} />{bills.length ? <ul className="divide-y divide-line">{bills.map((i) => <li key={i.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm"><Link href={`/invoices#${i.id}`} className="font-medium hover:text-brand-400">{i.no}</Link><span dir="auto" className="min-w-0 flex-1 text-white/70">{i.title}</span><span className="tabular-nums">{money(i.amount, i.currency)}</span><Tag tone={i.status === 'paid' ? 'green' : i.status === 'late' ? 'red' : 'gray'}>{i.status === 'paid' ? 'Paid' : i.status === 'late' ? 'Late' : i.status === 'check' ? 'Check it' : 'Not paid'}</Tag>{i.status !== 'paid' && i.status !== 'cancelled' && <CopyButton text={`${publicUrl()}/pay/${i.token}`}>Copy link</CopyButton>}</li>)}</ul> : <p className="px-5 py-4 text-sm text-white/60">No invoice for this deal yet.</p>}</Card>}
        </div>
        <div className="space-y-4">
          <Card><CardHead title="Links" />{links.length ? <ul className="divide-y divide-line">{links.map((l) => <li key={l.url}><a href={l.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-tint"><span className="w-28 shrink-0 text-white/60">{l.name}</span><span className="min-w-0 flex-1 truncate text-brand-400" dir="ltr">{l.url.replace(/^https?:\/\//, '')}</span><ExternalLink aria-hidden className="h-3.5 w-3.5 shrink-0 text-white/50" /></a></li>)}</ul> : <p className="px-5 py-4 text-sm text-white/60">No link yet. Add the live site, GitHub or Drive in Edit everything.</p>}</Card>
          {full && <Card><CardHead title="Money" />{d.price ? <div className="px-5 py-4"><div className="flex flex-wrap items-baseline justify-between gap-2"><span className="text-lg font-semibold">{money(d.paid, d.currency)} <span className="text-sm font-normal text-white/60">of {money(d.price, d.currency)}</span></span><span className="text-xs text-white/65">{d.left ? `${money(d.left, d.currency)} left` : 'Fully paid'}</span></div></div> : null}{pays.length ? <ul className="divide-y divide-line border-t border-line">{pays.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm"><span className="text-xs text-white/60">{fmtDate(p.paid_at)}</span><span className="min-w-0 flex-1 text-xs text-white/60" dir="auto">{[p.method, p.note].filter(Boolean).join(', ')}</span><span className="tabular-nums">{money(p.amount, p.currency)}</span></li>)}</ul> : <p className="border-t border-line px-5 py-4 text-sm text-white/60">No payment yet.</p>}</Card>}
        </div>
      </div>
    </>
  );
}
