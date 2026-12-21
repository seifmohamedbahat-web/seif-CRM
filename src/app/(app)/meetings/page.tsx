import Link from 'next/link';
import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { googleStatus } from '@/lib/integrations/google';
import { Card, CardHead, Empty, PageHeader, Tag } from '@/components/ui';
import { MeetingControls } from '@/components/meeting-row';
import { QuickAdd } from '@/components/quick-add';
import { CancelMeeting, SyncCalendar } from '@/components/work-ui';
import { fmtDate } from '@/lib/util';

export const metadata = { title: 'Meetings' };
export const dynamic = 'force-dynamic';

const SOURCE: Record<string, string> = { google: 'Google Calendar', manual: 'Added by hand', cal: 'Cal.com', 'cal.com': 'Cal.com' };

export default async function Meetings() {
  const u = await pageAccess('messages', 'view');
  const edit = can(u.role, 'messages', 'edit');
  const [upcoming, past, g] = await Promise.all([
    sql`select m.*, c.name from meetings m left join companies c on c.id = m.company_id where not m.cancelled and coalesce(m.ends_at, m.starts_at) > now() order by m.starts_at limit 100`,
    sql`select m.*, c.name from meetings m left join companies c on c.id = m.company_id where m.cancelled or m.starts_at is null or coalesce(m.ends_at, m.starts_at) <= now() order by m.starts_at desc nulls last limit 60`,
    googleStatus(),
  ]);
  const table = (rows: typeof upcoming, next: boolean) => (
    <div className="overflow-x-auto"><table className="w-full min-w-[820px]">
      <thead><tr className="border-b border-white/[0.07]"><th className="th">When</th><th className="th">Meeting</th><th className="th">With</th><th className="th">Link</th><th className="th">Status</th>{edit && <th className="th" aria-label="Actions" />}</tr></thead>
      <tbody className="divide-y divide-white/[0.05]">{rows.map((m) => (
        <tr key={m.id}>
          <td className="td whitespace-nowrap tabular-nums">{fmtDate(m.starts_at)}</td>
          <td className="td"><div dir="auto">{m.title ?? 'Meeting'}</div><div className="mt-0.5 text-xs text-white/60">{SOURCE[m.source] ?? m.source}</div></td>
          <td className="td">{m.company_id ? <Link href={`/leads/${m.company_id}`} className="font-medium hover:text-blue-300">{m.name}</Link> : null}<div className="text-xs text-white/60" dir="ltr">{m.attendee_email}</div></td>
          <td className="td">{m.link ? <a href={m.link} target="_blank" rel="noreferrer" className="text-blue-300 hover:underline">{m.link.includes('meet.google.com') ? 'Google Meet' : 'Open'}</a> : '—'}</td>
          <td className="td">{m.cancelled ? <Tag tone="red">Cancelled</Tag> : m.attended === true ? <Tag tone="green">Attended</Tag> : m.attended === false ? <Tag tone="red">No-show</Tag> : m.confirmed ? <Tag tone="green">Confirmed</Tag> : <Tag>Booked</Tag>}</td>
          {edit && <td className="td"><div className="flex justify-end gap-2">{!m.cancelled && <MeetingControls id={m.id} confirmed={m.confirmed} attended={m.attended} />}{next && <CancelMeeting id={m.id} />}</div></td>}
        </tr>
      ))}</tbody></table></div>
  );
  return (
    <>
      <PageHeader title="Meetings" sub={g.connected ? `Linked to Google Calendar (${g.email}). New meetings get a Google Meet link.` : 'Connect Google and every meeting gets a calendar event and a Google Meet link.'}
        actions={edit && <>{g.connected ? <SyncCalendar /> : can(u.role, 'team', 'full') && <Link href="/settings/connections" className="btn-ghost btn-sm">Connect Google</Link>}<QuickAdd kinds={['meeting']} label="Add meeting" /></>} />
      <div className="space-y-4">
        <Card><CardHead title="Upcoming" />{upcoming.length ? table(upcoming, true) : <Empty title="No upcoming meetings" />}</Card>
        <Card><CardHead title="Past" />{past.length ? table(past, false) : <Empty title="Nothing yet" />}</Card>
      </div>
    </>
  );
}
