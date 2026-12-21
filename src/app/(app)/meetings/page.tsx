import Link from 'next/link';
import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { appUrl, env } from '@/lib/env';
import { Card, CardHead, Empty, PageHeader, Pill } from '@/components/ui';
import { MeetingControls } from '@/components/meeting-row';
import { ActionForm } from '@/components/action';
import { addMeetingAction } from '@/actions/crm';
import { fmtDate } from '@/lib/util';
import { ExternalLink } from 'lucide-react';

export const metadata = { title: 'Meetings' };
export const dynamic = 'force-dynamic';

export default async function Meetings() {
  const u = await pageAccess('messages', 'view');
  const edit = can(u.role, 'messages', 'edit');
  const [rows, leads] = await Promise.all([
    sql`select m.*, c.name from meetings m left join companies c on c.id = m.company_id order by m.starts_at desc nulls last limit 60`,
    edit ? sql`select id, name from companies where status not in ('lost','unsubscribed') order by updated_at desc limit 200` : [],
  ]);
  const upcoming = rows.filter((r) => r.starts_at && new Date(r.starts_at) > new Date()).reverse();
  const past = rows.filter((r) => !r.starts_at || new Date(r.starts_at) <= new Date());
  const row = (m: (typeof rows)[number]) => (
    <li key={m.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">{m.company_id ? <Link href={`/leads/${m.company_id}`} className="text-sm font-bold hover:text-blue-300">{m.name}</Link> : <span className="text-sm font-bold">{m.attendee_email ?? 'Unmatched booking'}</span>}
          {m.confirmed && <Pill tone="green">confirmed</Pill>}{m.attended === true && <Pill tone="green">attended</Pill>}{m.attended === false && <Pill tone="red">no-show</Pill>}<Pill tone="gray">{m.source}</Pill></div>
        <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-white/45"><span className="font-mono">{fmtDate(m.starts_at)}</span>{m.link && <a href={m.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-300 hover:underline">Join <ExternalLink className="h-3 w-3" /></a>}</div>
      </div>
      {edit && <MeetingControls id={m.id} confirmed={m.confirmed} attended={m.attended} />}
    </li>
  );
  return (
    <>
      <PageHeader eyebrow="Sales" title="Demo" accent="meetings." sub="Bookings arrive from Cal.com automatically and move the lead to “meeting booked”." />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card><CardHead num="01" title="Upcoming" />{upcoming.length ? <ul className="divide-y divide-white/[0.06]">{upcoming.map(row)}</ul> : <Empty title="No upcoming meetings" sub="Your first real booked meeting is the Phase 2 milestone." />}</Card>
          <Card><CardHead num="02" title="Past" />{past.length ? <ul className="divide-y divide-white/[0.06]">{past.map(row)}</ul> : <Empty title="Nothing yet" />}</Card>
        </div>
        <div className="space-y-4">
          {edit && (
            <Card><CardHead title="Add manually" />
              <ActionForm action={addMeetingAction} className="space-y-3 p-5">
                <select name="company_id" className="field" required defaultValue=""><option value="" disabled>Choose lead…</option>{leads.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                <input type="datetime-local" name="starts_at" className="field" required />
                <input name="link" className="field" placeholder="Meeting link" dir="ltr" />
                <button className="btn-primary w-full">Add meeting</button>
              </ActionForm>
            </Card>
          )}
          <Card><CardHead title="Cal.com webhook" />
            <div className="space-y-2 p-5 text-xs leading-relaxed text-muted">
              <p>Cal.com → Settings → Developer → Webhooks → add:</p>
              <code className="block break-all rounded-lg border border-white/10 bg-black/40 p-2.5 font-mono text-[11px] text-blue-200">{appUrl()}/api/webhooks/cal</code>
              <p>Triggers: Booking created / rescheduled / cancelled / meeting ended. Set the same secret as <span className="font-mono text-white/70">CAL_WEBHOOK_SECRET</span> {env('CAL_WEBHOOK_SECRET') ? <Pill tone="green">set</Pill> : <Pill tone="amber">not set</Pill>}</p>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
