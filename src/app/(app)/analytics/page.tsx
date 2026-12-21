import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { funnel } from '@/lib/agents/analytics';
import { Card, CardHead, Empty, PageHeader, Stat } from '@/components/ui';
import { Funnel, Lines } from '@/components/charts';
import { SyncSocial, WeeklyReport } from '@/components/misc-ui';
import { has } from '@/lib/env';
import { metaConfigured } from '@/lib/integrations/meta';

export const metadata = { title: 'Analytics' };
export const dynamic = 'force-dynamic';

export default async function Analytics() {
  await pageAccess('analytics', 'view');
  const [f, stats, byIndustry, subjects] = await Promise.all([
    funnel(),
    sql`select platform, to_char(date, 'YYYY-MM-DD') d, followers, reach, posts_count from social_stats where date > now() - interval '60 days' order by date`,
    sql`select coalesce(c.industry, 'unknown') industry, count(*)::int leads, count(*) filter (where c.status in ('replied','meeting_booked','meeting_confirmed','deposit_paid','in_progress','delivered','paid_full'))::int won from companies c group by 1 order by leads desc limit 8`,
    sql`select left(m.subject, 60) subject, count(*)::int sent, count(*) filter (where m.replied)::int replies from messages m where m.direction = 'out' and m.status = 'sent' and m.step = 0 and m.subject is not null group by 1 order by sent desc limit 6`,
  ]);
  const metaOn = await metaConfigured();
  const platforms = Array.from(new Set(stats.map((s) => s.platform)));
  const series = platforms.map((p) => ({ name: p, points: stats.filter((s) => s.platform === p && s.followers !== null).map((s) => ({ x: s.d as string, y: Number(s.followers) })) })).filter((s) => s.points.length);
  const latest = platforms.map((p) => stats.filter((s) => s.platform === p).at(-1)).filter(Boolean);
  return (
    <>
      <PageHeader eyebrow="Work" title="Analytics &" accent="reports." sub="Sales funnel, social growth (Instagram, Facebook, TikTok) and a weekly report in Egyptian Arabic." actions={<SyncSocial />} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHead num="01" title="Sales funnel" /><div className="p-5"><Funnel stages={[{ label: 'Leads', value: f.leads }, { label: 'Demos', value: f.demos }, { label: 'Contacted', value: f.sent }, { label: 'Replies', value: f.replies }, { label: 'Meetings', value: f.meetings }, { label: 'Deposits', value: f.deposits }]} /></div></Card>
        <Card><CardHead num="02" title="Followers" sub="One snapshot per day per platform" />
          <div className="p-5">{series.length ? <Lines series={series} /> : <Empty title="No social data yet" sub={metaOn || has('WINDSOR_API_KEY') ? 'Press “Sync now”. History builds daily.' : 'Add META_ACCESS_TOKEN (Instagram/Facebook) or WINDSOR_API_KEY (TikTok) in Connections.'} />}</div></Card>
      </div>
      {latest.length > 0 && <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{latest.map((l) => <Stat key={l!.platform} label={`${l!.platform} followers`} value={Number(l!.followers ?? 0).toLocaleString()} hint={l!.reach ? `${Number(l!.reach).toLocaleString()} reach` : undefined} />)}</div>}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card><CardHead num="03" title="Which industries respond" />
          <div className="overflow-x-auto"><table className="w-full"><thead><tr className="border-b border-white/[0.07]"><th className="th">Industry</th><th className="th text-right">Leads</th><th className="th text-right">Replied+</th></tr></thead><tbody className="divide-y divide-white/[0.05]">{byIndustry.map((r) => <tr key={r.industry}><td className="td">{r.industry}</td><td className="td text-right font-mono">{r.leads}</td><td className="td text-right font-mono">{r.won}</td></tr>)}{!byIndustry.length && <tr><td colSpan={3}><Empty title="No data yet" /></td></tr>}</tbody></table></div>
        </Card>
        <Card><CardHead num="04" title="Subject lines" sub="First emails, by replies" />
          <div className="overflow-x-auto"><table className="w-full"><thead><tr className="border-b border-white/[0.07]"><th className="th">Subject</th><th className="th text-right">Sent</th><th className="th text-right">Replies</th></tr></thead><tbody className="divide-y divide-white/[0.05]">{subjects.map((r) => <tr key={r.subject}><td dir="auto" className="td">{r.subject}</td><td className="td text-right font-mono">{r.sent}</td><td className="td text-right font-mono">{r.replies}</td></tr>)}{!subjects.length && <tr><td colSpan={3}><Empty title="No sends yet" /></td></tr>}</tbody></table></div>
        </Card>
        <Card className="lg:col-span-2"><CardHead num="05" title="Weekly report" sub="Egyptian Arabic · what improved, what dropped, what to change" /><WeeklyReport /></Card>
      </div>
    </>
  );
}
