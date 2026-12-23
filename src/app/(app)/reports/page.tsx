import { CalendarDays, FileBarChart } from 'lucide-react';
import { openPage } from '@/lib/auth';
import { cairoToday, nice } from '@/lib/range';
import { monthOf, reportsOf, span, weeksIn, weekOf, type Report } from '@/lib/reports';
import { getSettings } from '@/lib/settings';
import { fmtDate } from '@/lib/util';
import { Card, PageHeader } from '@/components/ui';
import { ExportLinks, WriteReport } from '@/components/report-ui';

export const metadata = { title: 'Reports' };
export const dynamic = 'force-dynamic';

const Open = ({ title, dates, r, empty, first }: { title: string; dates: string; r?: Report; empty: string; first?: boolean }) => (r ? (
  <details open={first} className="group border-t border-line">
    <summary className="flex cursor-pointer items-center gap-3 px-5 py-3.5 hover:bg-tint"><span className="w-28 shrink-0 text-sm font-medium">{title}</span><span className="flex-1 text-xs text-white/60">{dates}</span><span className="text-xs text-brand-400 group-open:hidden">Read</span><span className="hidden text-xs text-white/60 group-open:inline">Close</span></summary>
    <div className="grid gap-5 px-5 pb-5 lg:grid-cols-[3fr_2fr]">
      <div><h4 className="text-xs font-medium text-white/60">Report</h4><p dir="auto" className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-white/85">{r.report}</p></div>
      <div className="rounded-xl border border-brand/40 p-4"><h4 className="text-xs font-medium text-brand-400">Plan for the next {r.kind === 'weekly' ? 'week' : 'month'}</h4><ol className="mt-2 list-decimal space-y-2 px-5 text-sm leading-relaxed text-white/85">{r.plan.map((p, i) => <li key={i} dir="auto">{p}</li>)}</ol></div>
      <div className="flex flex-wrap items-center gap-3 lg:col-span-2"><p className="mr-auto text-xs text-muted">Written {fmtDate(r.made)}</p><ExportLinks kind={r.kind} from={r.from} /></div>
    </div>
  </details>
) : <div className="flex items-center gap-3 border-t border-line px-5 py-3.5"><span className="w-28 shrink-0 text-sm text-white/60">{title}</span><span className="flex-1 text-xs text-white/50">{dates}</span><span className="text-xs text-white/50">{empty}</span></div>);

export default async function Reports() {
  await openPage('/reports');
  const [weekly, monthly, s] = await Promise.all([reportsOf('weekly'), reportsOf('monthly', 24), getSettings()]), today = cairoToday(), now = weekOf(today);
  const months = [...new Set([today.slice(0, 7), now.month, ...weekly.map((r) => r.to.slice(0, 7)), ...monthly.map((r) => r.from.slice(0, 7))])].sort().reverse(), newest = weekly[0]?.from;
  return (
    <>
      <PageHeader title="Reports" sub={`Seifo writes them by itself: every Thursday night the week and a plan for the next one, on day 1 the whole month. Then it calls you at ${s.calls.weekly.at} and ${s.calls.monthly.at}.`} actions={<div className="flex flex-wrap gap-2"><WriteReport kind="weekly">Write this week now</WriteReport><WriteReport kind="monthly" ghost>Write this month now</WriteReport><ExportLinks label="All reports" /></div>} />
      <div className="space-y-4">
        {months.map((m) => { const p = monthOf(`${m}-01`), r = monthly.find((x) => x.from === p.from); return (
          <Card key={m}>
            <div className="flex items-center gap-3 px-5 py-4"><CalendarDays aria-hidden className="h-5 w-5 text-brand-500" /><h2 className="flex-1 text-base font-semibold">{new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h2><span className="text-xs text-white/60">Month {p.n}</span></div>
            {weeksIn(m).map((w) => <Open key={w.from} title={`Week ${w.n}`} dates={span(w)} r={weekly.find((x) => x.from === w.from)} first={w.from === newest} empty={w.to >= today ? `Comes on ${nice(w.to, false)}` : 'No report'} />)}
            <Open title="Whole month" dates={span(p)} r={r} empty={p.to >= today ? `Comes on ${nice(monthOf(new Date(Date.parse(`${p.to}T12:00:00Z`) + 864e5).toISOString().slice(0, 10)).from, false)}` : 'No report'} />
          </Card>); })}
      </div>
      {!weekly.length && !monthly.length && <p className="mt-4 flex items-center gap-2 text-sm text-white/60"><FileBarChart aria-hidden className="h-4 w-4" />Nothing is written yet. The first one comes by itself, or press Write this week now.</p>}
    </>
  );
}
