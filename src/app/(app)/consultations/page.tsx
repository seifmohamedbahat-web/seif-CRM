import { Fragment } from 'react';
import Link from 'next/link';
import { look as sql } from '@/lib/db';
import { openPage } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { env, has } from '@/lib/env';
import { later } from '@/lib/later';
import { linksArePublic, publicUrl } from '@/lib/local';
import { getSettings } from '@/lib/settings';
import { googleStatus } from '@/lib/integrations/google';
import { callTypes, consultationPoints, consultationStats, isConsultation, syncCal } from '@/lib/consultations';
import { NOTES_COLUMNS } from '@/lib/meeting-notes';
import { SERIES } from '@/lib/palette';
import { within } from '@/lib/period';
import { nice, rangeOf, type RangeQuery } from '@/lib/range';
import { Card, CardHead, Delta, Empty, PageHeader, Stat, Stats, Tag } from '@/components/ui';
import { Columns } from '@/components/charts';
import { AddConsultation, CallButtons, SyncCal } from '@/components/consultation-ui';
import { RangePicker } from '@/components/range-picker';
import { CopyButton } from '@/components/work-ui';
import { NotesRow, type WithNotes } from '@/components/meeting-notes';
import { RecordButton } from '@/components/recorder';
import { fmtDate, money, sums } from '@/lib/util';

export const metadata = { title: 'Consultations' };
export const dynamic = 'force-dynamic';

export default async function Consultations({ searchParams }: { searchParams: Promise<RangeQuery> }) {
  const u = await openPage('/consultations');
  const edit = can(u.role, 'messages', 'edit'), full = can(u.role, 'money', 'full'), pay = can(u.role, 'money', 'edit');
  const range = rangeOf(await searchParams, 30);
  const list = (where: ReturnType<typeof sql>, order: ReturnType<typeof sql>, limit: number) => sql`select m.id, m.title, m.event_type, m.starts_at, m.link, m.guest_name, m.guest_phone, m.attendee_email, m.company_id, m.price::float price, m.currency, m.attended, m.cancelled, m.source, ${NOTES_COLUMNS()}, c.name, coalesce(c.is_client, false) client,
      coalesce(m.ends_at, m.starts_at) > now() coming, p.amount::float paid_amount, p.currency paid_currency, p.method from meetings m left join companies c on c.id = m.company_id left join lateral (select amount, currency, method from payments where meeting_id = m.id limit 1) p on true
    where ${isConsultation()} and ${where} order by m.starts_at ${order} limit ${limit}`;
  const [s, before, points, coming, past, types, settings, g, [any]] = await Promise.all([
    consultationStats(range), range.prev ? consultationStats(range.prev) : null, consultationPoints(range),
    list(sql`not m.cancelled and coalesce(m.ends_at, m.starts_at) > now()`, sql`asc`, 50), list(sql`(m.cancelled or coalesce(m.ends_at, m.starts_at) <= now()) and ${within('m.starts_at', range)}`, sql`desc`, 200),
    callTypes(), getSettings(), googleStatus().catch(() => ({ connected: false })), sql`select exists (select 1 from meetings where source = 'cal.com') yes`,
  ]);
  await later(async () => { await syncCal(); });
  const booking = env('CAL_BOOKING_URL') || settings.brand.bookingUrl, than = range.prev ? `${nice(range.prev.from)} to ${nice(range.prev.to)}` : undefined;
  const total = (x: { currency: string; total: number }[]) => (x.length === 1 ? x[0].total : 0);
  const comparable = before && s.money.length <= 1 && before.money.length <= 1 && (!s.money[0] || !before.money[0] || s.money[0].currency === before.money[0].currency);
  const table = (rows: typeof past) => (
    <div className="overflow-x-auto"><table className="w-full min-w-[820px]">
      <thead><tr className="border-b border-line"><th className="th">When</th><th className="th">Who</th><th className="th">What</th>{full && <th className="th text-right">Price</th>}<th className="th">Status</th>{(edit || pay) && <th className="th" aria-label="Actions" />}</tr></thead>
      <tbody className="divide-y divide-line">{rows.map((m) => (<Fragment key={m.id}>
        <tr>
          <td className="td whitespace-nowrap tabular-nums">{fmtDate(m.starts_at)}</td>
          <td className="td"><div dir="auto" className="font-medium">{m.company_id ? <Link href={`/leads/${m.company_id}`} className="hover:text-brand-400">{m.name}</Link> : m.guest_name ?? m.attendee_email ?? '—'}</div><div className="mt-0.5 text-xs text-white/60" dir="ltr">{[m.company_id && m.guest_name !== m.name ? m.guest_name : null, m.attendee_email, m.guest_phone].filter(Boolean).join(' · ')}</div></td>
          <td className="td"><div dir="auto">{m.event_type ?? m.title}</div>{m.coming && !m.cancelled && m.link && <a href={m.link} target="_blank" rel="noreferrer" className="text-xs text-brand-400 hover:underline">Join the call</a>}</td>
          {full && <td className="td whitespace-nowrap text-right tabular-nums">{m.paid_amount !== null ? <><div className="font-medium">{money(m.paid_amount, m.paid_currency)}</div><div className="text-xs text-white/60">{m.method ?? 'paid'}</div></> : m.price ? <span className="text-white/60">{money(m.price, m.currency)}</span> : '—'}</td>}
          <td className="td"><div className="flex flex-col gap-0.5">{m.cancelled ? <Tag tone="red">Cancelled</Tag> : m.attended === false ? <Tag tone="red">No-show</Tag> : m.coming ? <Tag tone="blue">Booked</Tag> : m.attended ? <Tag tone="green">They came</Tag> : <Tag>Took place</Tag>}{m.paid_amount !== null ? <Tag tone="green">Paid</Tag> : !m.cancelled && m.attended !== false && m.price ? <Tag tone="amber">Not paid yet</Tag> : null}{m.client && <Tag tone="green">Client</Tag>}</div></td>
          {(edit || pay) && <td className="td"><CallButtons edit={edit} money={pay} leads={can(u.role, 'leads', 'edit')} c={{ id: m.id, attended: m.attended, cancelled: m.cancelled, coming: m.coming, paid: m.paid_amount !== null, price: m.price, currency: m.currency, client: m.client }} />{edit && m.coming && !m.cancelled && new Date(m.starts_at).getTime() - Date.now() < 15 * 60_000 && <div className="mt-2"><RecordButton meeting={{ id: m.id, title: m.guest_name ?? m.title }}>Record</RecordButton></div>}</td>}
        </tr>
        {can(u.role, 'messages') && <NotesRow m={m as unknown as WithNotes} cols={4 + Number(full) + Number(edit || pay)} edit={edit} />}
      </Fragment>))}</tbody></table></div>
  );
  return (
    <>
      <PageHeader title="Consultations" sub="Calls people book on your Cal.com page, who came, and what they paid."
        actions={<>{booking && <><CopyButton text={booking}>Copy booking link</CopyButton><a href={booking} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">Open booking page</a></>}{edit && <AddConsultation google={g.connected} types={types} />}</>} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><RangePicker range={range} ahead />{edit && has('CAL_API_KEY') && <SyncCal />}</div>
      <Stats className="mb-4">
        {full && <Stat label="Money from consultations" value={sums(s.money, '0 EGP')} delta={comparable && <Delta now={total(s.money)} before={total(before.money)} than={than} />} hint={s.paid ? `${s.paid} paid, ${sums(s.average)} on average` : 'Nothing paid in these dates'} />}
        <Stat label="Booked" value={s.booked} delta={before && <Delta now={s.booked} before={before.booked} than={than} />} hint={`${s.upcoming} still to come`} />
        <Stat label="Took place" value={s.held} hint={s.noShowRate === null ? 'Nobody was expected yet' : `${100 - s.noShowRate}% of the people showed up`} />
        {full && <Stat label="Still to be paid" value={sums(s.unpaid, '0 EGP')} tone={s.unpaid.length ? 'warn' : 'default'} hint="Calls that took place" />}
        {!full && <Stat label="Coming" value={s.upcoming} />}
        <Stat label="No-shows" value={s.noShow} hint={s.noShowRate === null ? undefined : `${s.noShowRate}% of the calls`} /><Stat label="Cancelled" value={s.cancelled} hint={s.booked ? `${Math.round((s.cancelled / s.booked) * 100)}% of the bookings` : undefined} />
        <Stat label="Became clients" value={s.clients} hint={s.held ? `${Math.round((s.clients / s.held) * 100)}% of the calls` : undefined} /><Stat label="Not marked yet" value={s.unmarked} hint="Say who came, so the rates are right" />
      </Stats>
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card><CardHead title="Calls" sub={range.label} /><div className="p-5"><Columns label="Calls over time" points={points.map((p) => ({ key: p.key, label: p.label, values: p.calls }))} series={[{ key: 'held', name: 'Took place or coming', color: SERIES[0] }, { key: 'lost', name: 'No-show or cancelled', color: SERIES[1] }]} /></div></Card>
        {full && <Card><CardHead title="Money" sub={`${range.label}, in EGP`} /><div className="p-5"><Columns label="Money from consultations over time" format="egp" points={points.map((p) => ({ key: p.key, label: p.label, values: { money: p.money } }))} series={[{ key: 'money', name: 'Consultations', color: SERIES[3] }]} /></div></Card>}
      </div>
      <div className="space-y-4">
        {can(u.role, 'team', 'full') && !any.yes && !has('CAL_API_KEY') && (
          <Card>
            <CardHead title="Connect your Cal.com page" sub="Once. After that every booking comes here by itself" />
            <div className="flex flex-wrap items-center justify-between gap-3 p-5 text-sm text-white/75"><p>Press Sign in, then Allow in Cal.com. Your bookings, with the guest and the price, then come here within five minutes. No key is needed.</p><a className="btn-primary btn-sm" href="/api/signin/cal">Sign in to Cal.com</a></div>
            <details className="border-t border-line p-5 text-sm text-white/75"><summary className="cursor-pointer text-white/60">Or with a webhook, so a new booking is here the same second</summary>
            <ol className="mt-3 list-decimal space-y-2 pl-5">
              <li>In Cal.com open Settings, Developer, Webhooks, then New.</li>
              <li>Subscriber URL: <code className="break-all font-mono text-xs text-brand-400" dir="ltr">{publicUrl()}/api/webhooks/cal</code> <CopyButton text={`${publicUrl()}/api/webhooks/cal`} />{!linksArePublic() && <span className="block text-xs text-amber-300">This address only works on this computer. Use the online one.</span>}</li>
              <li>Events: Booking created, rescheduled, cancelled, paid, and No-show updated.</li>
              <li>Secret: the same text you saved in <Link href="/settings/connectors" className="text-brand-400 underline">Connectors</Link>, row Cal.com.{!has('CAL_WEBHOOK_SECRET') && ' Nothing is saved there yet.'}</li>
            </ol></details>
          </Card>
        )}
        <Card><CardHead title="Coming" />{coming.length ? table(coming) : <Empty title="No calls booked" sub={booking ? 'Send people your booking link.' : 'Save your Cal.com link in Connectors, then share it.'} />}</Card>
        <Card><CardHead title="Past" sub={range.label} />{past.length ? table(past) : <Empty title="No calls in these dates" />}</Card>
        {s.types.length > 0 && (
          <Card><CardHead title="By kind of call" sub={range.label} />
            <div className="overflow-x-auto"><table className="w-full min-w-[520px]"><thead><tr className="border-b border-line"><th className="th">Kind</th><th className="th text-right">Booked</th><th className="th text-right">Took place</th><th className="th text-right">Paid</th>{full && <th className="th text-right">Money</th>}</tr></thead>
              <tbody className="divide-y divide-line">{s.types.map((t) => <tr key={t.type}><td dir="auto" className="td">{t.type}</td><td className="td text-right tabular-nums">{t.booked}</td><td className="td text-right tabular-nums">{t.held}</td><td className="td text-right tabular-nums">{t.paid}</td>{full && <td className="td whitespace-nowrap text-right tabular-nums">{sums(t.money)}</td>}</tr>)}</tbody></table></div>
          </Card>
        )}
      </div>
    </>
  );
}
