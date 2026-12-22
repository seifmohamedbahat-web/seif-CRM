import Link from 'next/link';
import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { Card, CardHead, Empty, PageHeader, Stat, Stats, Tag } from '@/components/ui';
import { rangeOf } from '@/lib/range';
import { followupStats } from '@/lib/stats';
import { ActionButton } from '@/components/action';
import { QuickAdd } from '@/components/quick-add';
import { FollowupButtons } from '@/components/work-ui';
import { followupDoneAction } from '@/actions/work';
import { fmtDate, TZ } from '@/lib/util';

export const metadata = { title: 'Follow-ups' };
export const dynamic = 'force-dynamic';

export default async function Followups() {
  await pageAccess('leads', 'edit');
  const [n, open, done] = await Promise.all([
    followupStats(rangeOf({ range: '30' })),
    sql`select f.*, c.name company, c.phone, case when f.due_at < now() then 'late' when (f.due_at at time zone ${TZ})::date = (now() at time zone ${TZ})::date then 'today' else 'later' end bucket
      from followups f left join companies c on c.id = f.company_id where f.done_at is null order by f.due_at limit 300`,
    sql`select f.id, f.title, f.done_at, f.company_id, c.name company from followups f left join companies c on c.id = f.company_id where f.done_at is not null order by f.done_at desc limit 15`,
  ]);
  const row = (f: (typeof open)[number]) => (
    <li key={f.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div dir="auto" className="text-sm font-medium">{f.title}</div>
        <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-white/60">
          <Tag tone={f.bucket === 'late' ? 'red' : f.bucket === 'today' ? 'amber' : 'gray'}>{fmtDate(f.due_at)}</Tag><span className="capitalize">{f.channel}</span>
          {f.company_id && <Link href={`/leads/${f.company_id}`} className="text-blue-300 hover:underline">{f.company}</Link>}
          {f.phone && <a href={`tel:${f.phone}`} dir="ltr" className="hover:text-white">{f.phone}</a>}
        </div>
        {f.note && <p dir="auto" className="mt-1 text-xs text-white/60">{f.note}</p>}
      </div>
      <FollowupButtons id={f.id} />
    </li>
  );
  const groups = [['Late', 'late'], ['Today', 'today'], ['Later', 'later']].map(([t, b]) => [t, open.filter((f) => f.bucket === b)] as const).filter(([, l]) => l.length);
  return (
    <>
      <PageHeader title="Follow-ups" sub="Who to get back to, and when. Times are Cairo time." actions={<QuickAdd kinds={['followup']} label="Add follow-up" />} />
      <Stats className="mb-4">
        <Stat label="Late" value={open.filter((f) => f.bucket === 'late').length} tone={open.some((f) => f.bucket === 'late') ? 'warn' : 'default'} /><Stat label="Today" value={open.filter((f) => f.bucket === 'today').length} />
        <Stat label="Done in 30 days" value={n.done} hint={`of ${n.due} that were due`} /><Stat label="On time" value={n.due ? `${n.onTime}%` : '—'} hint="Last 30 days" />
      </Stats>
      <div className="space-y-4">
        {groups.length === 0 && <Card><Empty title="Nothing to follow up on" sub="Add one here, or from any lead or client page." /></Card>}
        {groups.map(([t, l]) => <Card key={t}><CardHead title={`${t} (${l.length})`} /><ul className="divide-y divide-white/[0.06]">{l.map(row)}</ul></Card>)}
        {done.length > 0 && <Card><CardHead title="Done" /><ul className="divide-y divide-white/[0.06]">{done.map((f) => <li key={f.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm"><span className="min-w-0 truncate text-white/65">{f.title}{f.company && ` (${f.company})`}</span><ActionButton run={followupDoneAction.bind(null, f.id, false)}>Reopen</ActionButton></li>)}</ul></Card>}
      </div>
    </>
  );
}
