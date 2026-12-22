import { Fragment } from 'react';
import Link from 'next/link';
import { look as sql } from '@/lib/db';
import { openPage } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { googleStatus } from '@/lib/integrations/google';
import { has } from '@/lib/env';
import { bookingsFromMail } from '@/lib/inbox';
import { MailBookings } from '@/components/mail-bookings';
import { later } from '@/lib/later';
import { NOTES_COLUMNS, syncNotes } from '@/lib/meeting-notes';
import { SITE_COLUMNS, siteAndDeal, type SiteAndDeal } from '@/lib/deals';
import { SERIES } from '@/lib/palette';
import { within } from '@/lib/period';
import { nice, rangeOf, type RangeQuery } from '@/lib/range';
import { meetingsAhead, meetingStats } from '@/lib/stats';
import { Card, CardHead, Delta, Empty, PageHeader, Stat, Stats, Tag } from '@/components/ui';
import { Columns } from '@/components/charts';
import { IsConsultation, MeetingControls } from '@/components/meeting-row';
import { QuickAdd } from '@/components/quick-add';
import { NotesRow, type WithNotes } from '@/components/meeting-notes';
import { RecordButton } from '@/components/recorder';
import { ActionButton } from '@/components/action';
import { syncNotesAction } from '@/actions/work';
import { RangePicker } from '@/components/range-picker';
import { SiteLinks } from '@/components/site-links';
import { CancelMeeting, SyncCalendar } from '@/components/work-ui';
import { fmtDate } from '@/lib/util';

export const metadata = { title: 'Meetings' };
export const dynamic = 'force-dynamic';

const SOURCE: Record<string, string> = { fathom: 'Found by Fathom', google: 'Google Calendar', manual: 'Added by hand', 'cal.com': 'Cal.com' };

export default async function Meetings({ searchParams }: { searchParams: Promise<RangeQuery & { open?: string }> }) {
  const u = await openPage('/meetings');
  const edit = can(u.role, 'messages', 'edit'), price = can(u.role, 'money', 'full'), sp = await searchParams, range = rangeOf(sp, 30);
  const list = (where: ReturnType<typeof sql>, order: ReturnType<typeof sql>, limit: number) => sql`select m.id, m.title, m.source, m.company_id, m.guest_name, m.attendee_email, m.link, m.cancelled, m.attended, m.confirmed, m.starts_at, coalesce(m.consultation, m.source = 'cal.com') call, c.name, ${NOTES_COLUMNS()}, ${SITE_COLUMNS()} from meetings m left join companies c on c.id = m.company_id ${siteAndDeal()} where ${where} order by m.starts_at ${order} nulls last limit ${limit}`;
  const [upcoming, past, s, before, ahead, g] = await Promise.all([
    list(sql`not m.cancelled and coalesce(m.ends_at, m.starts_at) > now()`, sql`asc`, 100), list(sql`(m.cancelled or m.starts_at is null or coalesce(m.ends_at, m.starts_at) <= now()) and ${within('m.starts_at', range)}`, sql`desc`, 150),
    meetingStats(range), range.prev ? meetingStats({ ...range, ...range.prev }) : null, meetingsAhead(), googleStatus(),
  ]);
  if (has('FATHOM_API_KEY')) await later(() => syncNotes());
  const mails = can(u.role, 'personal') ? await bookingsFromMail() : [];
  const now = new Date(), than = range.prev ? `${nice(range.prev.from)} to ${nice(range.prev.to)}` : undefined;
  const table = (rows: typeof upcoming, next: boolean) => (
    <div className="overflow-x-auto"><table className="w-full min-w-[860px]">
      <thead><tr className="border-b border-line"><th className="th">When</th><th className="th">Meeting</th><th className="th">With</th><th className="th">Link</th><th className="th">Status</th>{edit && <th className="th" aria-label="Actions" />}</tr></thead>
      <tbody className="divide-y divide-line">{rows.map((m) => (<Fragment key={m.id}>
        <tr>
          <td className="td whitespace-nowrap tabular-nums">{fmtDate(m.starts_at)}</td>
          <td className="td"><div dir="auto">{m.title ?? 'Meeting'}</div><div className="mt-0.5 text-xs text-white/60">{m.call ? <Link href="/consultations" className="hover:text-white">Consultation</Link> : <>{SOURCE[m.source] ?? m.source}{edit && !m.cancelled && <div><IsConsultation id={m.id} /></div>}</>}</div></td>
          <td className="td"><div dir="auto">{m.company_id ? <Link href={`/leads/${m.company_id}`} className="font-medium hover:text-brand-400">{m.name}</Link> : m.guest_name}</div><div className="text-xs text-white/60" dir="ltr">{m.attendee_email}</div>{m.company_id && <div className="mt-1"><SiteLinks s={m as unknown as SiteAndDeal} price={price} /></div>}</td>
          <td className="td">{m.link ? <a href={m.link} target="_blank" rel="noreferrer" className="text-brand-400 hover:underline">{m.link.includes('meet.google.com') ? 'Google Meet' : 'Open'}</a> : '—'}</td>
          <td className="td">{m.cancelled ? <Tag tone="red">Cancelled</Tag> : m.attended === true ? <Tag tone="green">Attended</Tag> : m.attended === false ? <Tag tone="red">No-show</Tag> : m.confirmed ? <Tag tone="green">Confirmed</Tag> : <Tag>Booked</Tag>}</td>
          {edit && <td className="td"><div className="flex flex-wrap justify-end gap-2">{!m.cancelled && <MeetingControls id={m.id} confirmed={m.confirmed} attended={m.attended} started={!m.starts_at || new Date(m.starts_at) <= now} />}{edit && !m.cancelled && next && new Date(m.starts_at).getTime() - now.getTime() < 15 * 60_000 && <RecordButton meeting={{ id: m.id, title: m.title }}>Record</RecordButton>}{next && <CancelMeeting id={m.id} />}</div></td>}
        </tr>
        <NotesRow m={m as unknown as WithNotes} cols={edit ? 6 : 5} open={sp.open === m.id} edit={edit} />
      </Fragment>))}</tbody></table></div>
  );
  return (
    <>
      <PageHeader title="Meetings" sub={g.connected ? `Linked to Google Calendar (${g.email}). New meetings get a Google Meet link.` : 'Connect Google and every meeting gets a calendar event and a Google Meet link.'}
        actions={edit && <>{g.connected ? <SyncCalendar /> : can(u.role, 'team', 'full') && <Link href="/settings/connectors" className="btn-ghost btn-sm">Connect Google</Link>}{has('FATHOM_API_KEY') && <ActionButton run={syncNotesAction}>Get new notes</ActionButton>}<RecordButton /><QuickAdd kinds={['meeting']} label="Add meeting" /></>} />
      <div className="mb-4"><RangePicker range={range} ahead /></div>
      <MailBookings list={mails} />
      <Stats className="mb-4">
        <Stat label="Still to come" value={ahead} /><Stat label="Booked" value={s.booked} delta={before && <Delta now={s.booked} before={before.booked} than={than} />} hint={range.label} />
        <Stat label="Took place" value={s.held} hint={s.showRate === null ? undefined : `${s.showRate}% of the people showed up`} /><Stat label="No-show or cancelled" value={s.noShow + s.cancelled} hint={`${s.noShow} no-show, ${s.cancelled} cancelled`} />
      </Stats>
      <div className="space-y-4">
        <Card><CardHead title="Upcoming" />{upcoming.length ? table(upcoming, true) : <Empty title="No upcoming meetings" />}</Card>
        <Card><CardHead title="Meetings over time" sub={range.label} /><div className="p-5"><Columns label="Meetings over time" points={s.points} series={[{ key: 'held', name: 'Took place or coming', color: SERIES[0] }, { key: 'lost', name: 'No-show or cancelled', color: SERIES[1] }]} height={130} /></div></Card>
        <Card><CardHead title="Past" sub={range.label} />{past.length ? table(past, false) : <Empty title="No meetings in these dates" />}</Card>
      </div>
    </>
  );
}
