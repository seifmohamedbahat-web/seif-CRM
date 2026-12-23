import { projectProfits } from '@/lib/costs';
import { ProjectProfits } from '@/components/project-profit';
import Link from 'next/link';
import { openPage } from '@/lib/auth';
import { can, type Role } from '@/lib/rbac';
import { OPENS } from '@/lib/menu';
import { has } from '@/lib/env';
import { metaConfigured } from '@/lib/integrations/meta';
import { FB_NUMBERS, IG_NUMBERS } from '@/lib/integrations/meta-insights';
import { facebookNow, instagramNow } from '@/lib/meta-cache';
import { metaCompare } from '@/lib/stats-meta';
import { consultationPoints, consultationStats } from '@/lib/consultations';
import { bySource } from '@/lib/income';
import { SERIES } from '@/lib/palette';
import { categoryLabel } from '@/lib/profit';
import { nice, rangeOf, type RangeQuery } from '@/lib/range';
import { agentStats, bySteps, cohort, contentStats, conversion, dealStats, followupStats, leadStats, mailStats, meetingStats, moneyStats, splitBy, standsOut, weekday } from '@/lib/stats';
import { Card, CardHead, Delta, Empty, PageHeader, Stat, Stats, Tag } from '@/components/ui';
import { Columns, Lines, Rows } from '@/components/charts';
import { Conversions, hours, SplitTable, StepTable } from '@/components/outreach-stats';
import { RangePicker } from '@/components/range-picker';
import { MoneyBySource } from '@/components/source-card';
import { SyncSocial, WeeklyReport } from '@/components/misc-ui';
import { cn, fmtDate, money, sums } from '@/lib/util';

export const metadata = { title: 'Analytics' };
export const dynamic = 'force-dynamic';

const TABS = { overview: 'Overview', outreach: 'Outreach', money: 'Money', meetings: 'Meetings and calls', content: 'Content', meta: 'Instagram and Facebook', agents: 'Agents' } as const;
type Tab = keyof typeof TABS;
/** Sales sees the outreach part and finance the money part, on the overview too. */
const sees = (r: Role) => ({ leads: can(r, 'leads'), mail: can(r, 'messages'), money: can(r, 'money', 'full'), content: can(r, 'content'), agents: can(r, 'agents', 'full'), calls: OPENS['/consultations'](r) });
type Sees = ReturnType<typeof sees>;
const LANGUAGE: Record<string, string> = { 'ar-eg': 'Egyptian Arabic', 'ar-gulf': 'Gulf Arabic', en: 'English' };
const SOURCE: Record<string, string> = { google_maps: 'Google Maps', instagram: 'Instagram', linkedin: 'LinkedIn', manual: 'By hand', csv: 'File', other: 'Other' };
const countries = new Intl.DisplayNames(['en'], { type: 'region' });
const country = (c: string) => (/^[A-Z]{2}$/.test(c) ? countries.of(c) ?? c : c);
const word = (s: string) => { const t = s.replace(/_/g, ' '); return t ? t[0].toUpperCase() + t.slice(1) : t; };
const than = (r: ReturnType<typeof rangeOf>) => (r.prev ? `${nice(r.prev.from)} to ${nice(r.prev.to)}` : undefined);

export default async function Analytics({ searchParams }: { searchParams: Promise<RangeQuery & { tab?: string }> }) {
  const u = await openPage('/analytics'), sp = await searchParams, see = sees(u.role);
  const open: Record<Tab, boolean> = { overview: true, outreach: see.mail, money: see.money, meetings: see.mail || see.money, content: see.content, meta: see.content, agents: see.agents };
  const tabs = (Object.keys(TABS) as Tab[]).filter((t) => open[t]);
  const tab = tabs.find((t) => t === sp.tab) ?? 'overview', range = rangeOf(sp, 30);
  const href = (t: Tab) => { const p = new URLSearchParams(); if (t !== 'overview') p.set('tab', t); for (const k of ['range', 'from', 'to'] as const) if (typeof sp[k] === 'string') p.set(k, sp[k]); return `/analytics?${p}`; };
  const body = { overview: () => <Overview range={range} see={see} />, outreach: () => <Outreach range={range} />, money: () => <Money range={range} />, meetings: () => <Meetings range={range} see={see} />, content: () => <Content range={range} />, meta: () => <MetaTab range={range} />, agents: () => <Agents range={range} /> }[tab]();
  return (
    <>
      <PageHeader title="Analytics" sub="Every number of the CRM, for the dates you choose. The small percentage says how it changed against the days before." actions={tab === 'content' ? <SyncSocial /> : undefined} />
      <nav aria-label="Analytics" className="mb-4 flex gap-x-5 overflow-x-auto overflow-y-hidden border-b border-line text-sm">{tabs.map((t) => <Link key={t} href={href(t)} aria-current={t === tab ? 'page' : undefined} className={cn('-mb-px whitespace-nowrap border-b-2 pb-2.5', t === tab ? 'border-brand-500 text-white' : 'border-transparent text-white/60 hover:text-white')}>{TABS[t]}</Link>)}</nav>
      <div className="mb-4"><RangePicker range={range} /></div>
      <div className="space-y-4">{body}</div>
    </>
  );
}
type P = { range: ReturnType<typeof rangeOf> };

async function Overview({ range, see }: P & { see: Sees }) {
  const { prev } = range, vs = than(range);
  const [rows, before, mail, leads, leadsBefore, meets, f, deals, m, c] = await Promise.all([see.leads ? cohort(range) : [], see.leads && prev ? cohort(prev) : null, see.mail ? mailStats(range) : null, see.leads ? leadStats(range) : null, see.leads && prev ? leadStats({ ...range, ...prev }) : null, see.mail || see.money ? meetingStats(range) : null, see.leads ? followupStats(range) : null, see.money ? dealStats(range) : null, see.money ? moneyStats(range) : null, see.money ? consultationStats(range) : null]);
  const t = conversion(rows), was = before && conversion(before), notes = standsOut({ rows, deals, followups: f, unmarked: c?.unmarked });
  return (
    <>
      <Stats>
        {m && <Stat label="Money in" value={money(Math.round(m.total))} delta={<Delta now={m.total} before={prev && m.before} than={vs} />} hint={m.margin === null ? undefined : `${m.margin}% is profit`} />}
        {leads && <Stat label="New leads" value={leads.added} delta={leadsBefore && <Delta now={leads.added} before={leadsBefore.added} than={vs} />} hint={`${leads.withEmail}% have an email`} />}
        {leads && <Stat label="Answered" value={`${t.replyRate}%`} delta={was && was.contacted > 0 && t.contacted > 0 && <Delta now={t.replyRate} before={was.replyRate} than={vs} />} hint={`${t.replied} of ${t.contacted} leads`} />}
        {leads && <Stat label="Became clients" value={`${t.clientRate}%`} hint={`${t.clients} of ${t.contacted} leads`} />}
        {meets && <Stat label="Meetings" value={meets.booked} hint={meets.showRate === null ? undefined : `${meets.showRate}% showed up`} />}
        {c && <Stat label="Consultations" value={c.booked} hint={`${sums(c.money, '0 EGP')} paid`} />}
        {f && <Stat label="Follow-ups on time" value={f.due ? `${f.onTime}%` : '—'} hint={`${f.done} of ${f.due} done`} />}
        {deals && <Stat label="Deals won" value={deals.won} hint={deals.winRate === null ? undefined : `${deals.winRate}% win rate`} />}
      </Stats>
      {notes.length > 0 && <Card><CardHead title="What stands out" /><ul className="divide-y divide-line">{notes.map((n) => <li key={n.text} dir="auto" className="px-5 py-3 text-sm">{n.href ? <Link href={n.href} className="hover:text-brand-400">{n.text}</Link> : n.text}</li>)}</ul></Card>}
      {leads && <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHead title="From a message to a client" sub="Share of the leads you first wrote to in these dates" /><div className="p-5"><Conversions t={t} /></div></Card>
        <Card><CardHead title="New leads" sub={range.label} /><div className="p-5"><Columns label="New leads over time" points={leads.points} series={[{ key: 'leads', name: 'New leads' }]} /></div></Card>
        {mail && <Card><CardHead title="Messages that went out" sub={`${mail.sent} sent, ${mail.failed} failed`} /><div className="p-5"><Columns label="Messages over time" points={mail.points} series={[{ key: 'sent', name: 'Messages' }]} /></div></Card>}
        {mail && <Card><CardHead title="Answers that came in" sub={`${mail.answers} answers`} /><div className="p-5"><Columns label="Answers over time" points={mail.points} series={[{ key: 'answers', name: 'Answers', color: SERIES[2] }]} /></div></Card>}
        <Card><CardHead title="Where leads come from" sub={range.label} /><div className="p-5"><Rows rows={leads.sources.map((x) => ({ name: SOURCE[x.name] ?? x.name, value: x.value }))} /></div></Card>
        <Card><CardHead title="Leads by industry" sub={range.label} /><div className="p-5"><Rows rows={leads.industries.slice(0, 8)} /></div></Card>
        <Card><CardHead title="Leads by city" sub={range.label} /><div className="p-5"><Rows rows={leads.cities.slice(0, 8)} /></div></Card>
        <Card><CardHead title="Where every lead is now" sub="All leads that are not clients yet" /><div className="p-5"><Rows rows={leads.statuses.map((x) => ({ name: word(x.name), value: x.value, href: `/leads?status=${x.name}` }))} empty="No leads yet" /></div></Card>
      </div>}
      <Card><CardHead title="Weekly report" sub="The last seven days. The saved reports and plans of every week and month are in Reports" /><WeeklyReport /></Card>
    </>
  );
}

async function Outreach({ range }: P) {
  const { prev } = range, vs = than(range), [rows, before, mail] = await Promise.all([cohort(range), prev ? cohort(prev) : null, mailStats(range)]);
  const t = conversion(rows), was = before && before.length ? conversion(before) : null;
  const d = (now: number, b?: number, good?: 'up' | 'down') => (was && t.contacted ? <Delta now={now} before={b} than={vs} good={good} /> : undefined);
  return (
    <>
      <Stats>
        <Stat label="Leads you wrote to" value={t.contacted} delta={before && <Delta now={t.contacted} before={before.length} than={vs} />} hint={`${mail.sent} messages, ${t.touches} for each lead`} />
        <Stat label="Opened the demo" value={`${t.openRate}%`} delta={d(t.openRate, was?.openRate)} hint={`${t.opened} leads`} />
        <Stat label="Answered" value={`${t.replyRate}%`} delta={d(t.replyRate, was?.replyRate)} hint={`${t.replied} leads, ${t.interested} interested`} />
        <Stat label="Became clients" value={`${t.clientRate}%`} delta={d(t.clientRate, was?.clientRate)} hint={`${t.clients} leads${t.paid.length ? `, ${sums(t.paid)}` : ''}`} />
        <Stat label="Booked a meeting" value={`${t.meetingRate}%`} delta={d(t.meetingRate, was?.meetingRate)} hint={`${t.meetings} leads`} />
        <Stat label="Time to the first answer" value={hours(t.replyHours)} hint="Half of them answer faster" />
        <Stat label="Address does not exist" value={`${t.bounceRate}%`} delta={d(t.bounceRate, was?.bounceRate, 'down')} tone={t.bounceRate >= 5 ? 'warn' : 'default'} hint="Keep it under 5%" />
        <Stat label="Unsubscribed" value={`${t.unsubscribeRate}%`} delta={d(t.unsubscribeRate, was?.unsubscribeRate, 'down')} tone={t.unsubscribeRate >= 2 ? 'warn' : 'default'} hint={`${t.unsubscribed} leads`} />
      </Stats>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card><CardHead title="From a message to a client" sub="Share of everybody you first wrote to in these dates, also when they answered later" /><div className="p-5">{t.contacted ? <Conversions t={t} /> : <Empty title="No messages went out in these dates" />}</div></Card>
        <StepTable rows={bySteps(rows)} />
        <Card><CardHead title="Messages that went out" sub={range.label} /><div className="p-5"><Columns label="Messages over time" points={mail.points} series={[{ key: 'sent', name: 'Messages' }]} /></div></Card>
        <Card><CardHead title="Answers that came in" sub={range.label} /><div className="p-5"><Columns label="Answers over time" points={mail.points} series={[{ key: 'answers', name: 'Answers', color: SERIES[2] }]} /></div></Card>
      </div>
      <p className="text-xs text-white/60">The small number is how many leads stand behind the rate. Under five leads a rate says little.</p>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <SplitTable title="By industry" rows={splitBy(rows, (r) => r.industry)} /><SplitTable title="By city" rows={splitBy(rows, (r) => r.city)} />
        <SplitTable title="By channel" rows={splitBy(rows, (r) => r.channel)} name={word} /><SplitTable title="By where the lead came from" rows={splitBy(rows, (r) => r.source)} name={(n) => SOURCE[n] ?? n} />
        <SplitTable title="By subject line" sub="Of the first email" rows={splitBy(rows.filter((r) => r.channel === 'email'), (r) => r.subject)} /><SplitTable title="By language" rows={splitBy(rows, (r) => r.language)} name={(n) => LANGUAGE[n] ?? n} />
        <SplitTable title="By day of the week" sub="The day the first message went out, Cairo time" rows={splitBy(rows, (r) => weekday(r.at))} /><SplitTable title="By country" rows={splitBy(rows, (r) => r.country)} name={country} />
      </div>
    </>
  );
}

async function Money({ range }: P) {
  const vs = than(range), [m, all, d, c, projects] = await Promise.all([moneyStats(range), bySource({ from: null, to: null }), dealStats(range), consultationStats(range), projectProfits(range)]);
  const direct = projects.reduce((n, p) => n + p.cost, 0);
  const off = [...(has('IMPACT_ACCOUNT_SID', 'IMPACT_AUTH_TOKEN') ? [] : ['shopify_affiliate']), ...(has('SHOPIFY_PARTNER_ID', 'SHOPIFY_PARTNER_TOKEN') ? [] : ['shopify_partner'])];
  return (
    <>
      <Stats>
        <Stat label="Money in" value={money(Math.round(m.total))} delta={<Delta now={m.total} before={range.prev && m.before} than={vs} />} hint={`${m.count} payments`} />
        <Stat label="Money out" value={money(Math.round(m.spent))} delta={<Delta now={m.spent} before={range.prev && m.spentBefore} than={vs} good="down" />} hint={direct ? `${money(direct)} for projects, ${money(Math.round(m.spent - direct))} for everything else` : undefined} />
        <Stat label="Final net profit" value={money(Math.round(m.profit))} hint={m.margin === null ? undefined : `${m.margin}% of the money in`} tone={m.profit < 0 ? 'warn' : 'default'} />
        <Stat label="Average payment" value={money(m.average)} />
        <Stat label="Deals won" value={d.won} hint={d.winRate === null ? undefined : `${d.winRate}% win rate, ${d.lost} lost`} />
        <Stat label="Average deal" value={sums(d.average)} hint={d.days ? `Delivered in ${d.days} days on average` : undefined} />
        <Stat label="Clients still owe you" value={sums(d.left, '0 EGP')} hint={`${sums(d.offered, '0 EGP')} in offers`} />
        <Stat label="Average consultation" value={sums(c.average)} hint={`${c.paid} paid`} />
      </Stats>
      <MoneyBySource m={m} all={all} label={range.label} than={vs} off={off} />
      <ProjectProfits list={projects} label={range.label} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card><CardHead title="Money out" sub={`${range.label}, in EGP`} /><div className="p-5"><Columns label="Money out over time" format="egp" points={m.points.map((p) => ({ key: p.key, label: p.label, values: { spent: p.spent } }))} series={[{ key: 'spent', name: 'Money out', color: SERIES[1] }]} /></div></Card>
        <Card><CardHead title="Where money went" sub={`${range.label}, in EGP`} /><div className="p-5"><Rows format="egp" rows={m.categories.map((x) => ({ name: categoryLabel(x.name), value: x.total }))} /></div></Card>
        <Card><CardHead title="Best clients" sub={`${range.label}, in EGP`} /><div className="p-5"><Rows format="egp" rows={m.clients.slice(0, 10).map((x) => ({ name: x.name, value: x.total, href: `/leads/${x.id}` }))} /></div></Card>
        <Card><CardHead title="How they paid you" sub={`${range.label}, in EGP`} /><div className="p-5"><Rows format="egp" rows={m.methods.map((x) => ({ name: x.name, value: x.total }))} /></div></Card>
      </div>
    </>
  );
}

async function Meetings({ range, see: { money: full, calls } }: P & { see: Sees }) {
  const [m, c, points, before] = await Promise.all([meetingStats(range), consultationStats(range), consultationPoints(range), range.prev ? meetingStats({ ...range, ...range.prev }) : null]);
  const both = [{ key: 'held', name: 'Took place or coming', color: SERIES[0] }, { key: 'lost', name: 'No-show or cancelled', color: SERIES[1] }];
  return (
    <>
      <Stats>
        <Stat label="Meetings and calls" value={m.booked} delta={before && <Delta now={m.booked} before={before.booked} than={than(range)} />} hint={`${m.ahead} still to come`} />
        <Stat label="Showed up" value={m.showRate === null ? '—' : `${m.showRate}%`} hint={`${m.held} took place, ${m.noShow} no-show`} /><Stat label="Cancelled" value={m.cancelled} hint={m.booked ? `${Math.round((m.cancelled / m.booked) * 100)}% of all` : undefined} /><Stat label="Leads you met" value={m.leads} />
        <Stat label="Consultations" value={c.booked} hint={`${c.held} took place`} />{full && <Stat label="Money from consultations" value={sums(c.money, '0 EGP')} hint={`${c.paid} paid`} />}<Stat label="Consultation no-shows" value={c.noShowRate === null ? '—' : `${c.noShowRate}%`} hint={`${c.noShow} calls`} /><Stat label="Consultations to clients" value={c.held ? `${Math.round((c.clients / c.held) * 100)}%` : '—'} hint={`${c.clients} ${c.clients === 1 ? 'person' : 'people'}`} />
      </Stats>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHead title="All meetings" sub={range.label} /><div className="p-5"><Columns label="Meetings over time" points={m.points} series={both} /></div></Card>
        <Card><CardHead title="Consultations" sub={range.label} right={calls && <Link href="/consultations" className="btn-ghost btn-sm">Open</Link>} /><div className="p-5"><Columns label="Consultations over time" points={points.map((p) => ({ key: p.key, label: p.label, values: p.calls }))} series={both} /></div></Card>
        {full && <Card className="lg:col-span-2"><CardHead title="Money from consultations" sub={`${range.label}, in EGP`} /><div className="p-5"><Columns label="Money from consultations over time" format="egp" points={points.map((p) => ({ key: p.key, label: p.label, values: { money: p.money } }))} series={[{ key: 'money', name: 'Consultations', color: SERIES[3] }]} /></div></Card>}
      </div>
    </>
  );
}

async function Content({ range }: P) {
  const [c, meta] = await Promise.all([contentStats(range), metaConfigured()]);
  const days = [...new Set(c.followers.flatMap((f) => f.points.map((p) => p.x)))].sort(), series = c.followers.slice(0, 5).map((f) => ({ key: f.platform, name: word(f.platform) }));
  return (
    <>
      <Stats>
        <Stat label="Posts" value={c.posts} hint={`${c.waiting} waiting for you, ${c.approved} approved`} /><Stat label="Views" value={c.views.toLocaleString('en-US')} hint={c.posts ? `${Math.round(c.views / c.posts).toLocaleString('en-US')} for each post` : undefined} />
        <Stat label="Engagement" value={`${c.engagement}%`} hint="Likes, comments, shares and saves of the views" /><Stat label="New followers" value={c.followers.reduce((n, f) => n + f.grew, 0).toLocaleString('en-US')} hint={c.followers.map((f) => `${word(f.platform)} ${f.now.toLocaleString('en-US')}`).join(', ') || 'No account read yet'} />
      </Stats>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card><CardHead title="Followers" sub="One number a day for each account" /><div className="p-5">{days.length ? <Lines label="Followers over time" series={series} points={days.map((d) => ({ key: d, label: nice(d, false), values: Object.fromEntries(c.followers.map((f) => [f.platform, f.points.find((p) => p.x === d)?.y])) }))} /> : <Empty title="Nothing read in these dates" sub={meta || has('METRICOOL') ? 'Press Sync now. After that it is read every day.' : 'Connect YouTube or Instagram in Connectors, then press Sync now.'} />}</div></Card>
        <Card><CardHead title="Views by network" sub={range.label} /><div className="p-5"><Rows rows={c.platforms.map((p) => ({ name: `${word(p.name)}, ${p.posts} ${p.posts === 1 ? 'post' : 'posts'}`, value: p.value }))} /></div></Card>
      </div>
      <Card><CardHead title="Best posts" sub={`${range.label}, by views`} />
        {!c.top.length ? <Empty title="No posts in these dates" sub="Open Content and press Read my accounts." /> : <div className="overflow-x-auto"><table className="w-full min-w-[560px]"><thead><tr className="border-b border-line"><th className="th">Post</th><th className="th">Network</th><th className="th text-right">Views</th><th className="th text-right">Likes</th><th className="th text-right">Comments</th><th className="th">Date</th></tr></thead>
          <tbody className="divide-y divide-line">{c.top.map((p, i) => <tr key={i}><td dir="auto" className="td max-w-[280px] truncate">{p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="hover:text-brand-400">{p.title || 'Open'}</a> : p.title}</td><td className="td">{word(p.platform)}</td>{[p.views, p.likes, p.comments].map((n, k) => <td key={k} className="td text-right tabular-nums">{n?.toLocaleString('en-US') ?? '—'}</td>)}<td className="td whitespace-nowrap text-xs text-white/60">{fmtDate(p.posted_at)}</td></tr>)}</tbody></table></div>}
      </Card>
    </>
  );
}

const n = (v: number | null) => (v === null ? 'n/a' : v.toLocaleString('en-US'));
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : 'n/a');
/** Both Meta accounts in one place: what Meta says (live), then what your own posts say (from the CRM). */
async function MetaTab({ range }: P) {
  const [ig, fb, cmp] = await Promise.all([instagramNow(range.from, range.to).catch(() => null), facebookNow(range.from, range.to).catch(() => null), metaCompare(range)]);
  const a = cmp.instagram, b = cmp.facebook, read = (x: { name: string; value: number | null }[] | undefined, k: string) => x?.find((v) => v.name === k)?.value ?? null;
  const rate = (p: typeof a) => pct(p.likes + p.comments + p.shares + p.saves, p.views);
  return (
    <>
      {!ig && !fb && <Card><div className="p-5 text-sm text-white/70">Meta is not connected, so the live numbers are missing. The numbers from your saved posts are below. Connect Instagram and Facebook in <Link href="/settings/connectors" className="underline">Connectors</Link>.</div></Card>}
      {ig && (
        <>
          <Stats>
            <Stat label="Instagram: people reached" value={n(read(ig.numbers, 'reach'))} hint={`Last ${ig.days} days`} /><Stat label="Profile visits" value={n(read(ig.numbers, 'profile_views'))} hint="People who opened your profile" />
            <Stat label="People who did something" value={n(read(ig.numbers, 'accounts_engaged'))} hint="Liked, commented, shared, saved or tapped" /><Stat label="Taps on your link" value={n(read(ig.numbers, 'website_clicks'))} hint="From your profile to your site" />
          </Stats>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Card><CardHead title="Instagram, what people did" sub={`Last ${ig.days} days`} /><div className="p-5"><Rows empty="Meta did not give these numbers. Reconnect Meta with the insights permission." rows={ig.numbers.filter((x) => x.value !== null && ['total_interactions', 'likes', 'comments', 'shares', 'saves', 'replies'].includes(x.name)).map((x) => ({ name: IG_NUMBERS[x.name as keyof typeof IG_NUMBERS], value: x.value ?? 0 }))} /></div></Card>
            <Card><CardHead title="Reach each day" sub="People who saw your content" /><div className="p-5">{ig.series.length ? <Columns label="Instagram reach each day" points={ig.series.map((s) => ({ key: s.day, label: nice(s.day, false), values: { reach: s.value } }))} series={[{ key: 'reach', name: 'Reach' }]} /> : <p className="py-6 text-center text-xs text-white/60">No daily numbers from Meta yet</p>}</div></Card>
            <Card><CardHead title="Who follows you: age" sub="Instagram" /><div className="p-5"><Rows empty="Meta shows this only for accounts with 100 followers or more" rows={ig.audience.age} /></div></Card>
            <Card><CardHead title="Who follows you: gender" sub="Instagram" /><div className="p-5"><Rows empty="Meta shows this only for accounts with 100 followers or more" rows={ig.audience.gender.map((g) => ({ ...g, name: g.name === 'F' ? 'Women' : g.name === 'M' ? 'Men' : 'Not said' }))} /></div></Card>
            <Card><CardHead title="Where they live: cities" sub="Instagram" /><div className="p-5"><Rows empty="No city numbers from Meta yet" rows={ig.audience.city} /></div></Card>
            <Card><CardHead title="Where they live: countries" sub="Instagram" /><div className="p-5"><Rows empty="No country numbers from Meta yet" rows={ig.audience.country.map((c) => ({ ...c, name: country(c.name) }))} /></div></Card>
          </div>
        </>
      )}
      {fb && (
        <Card><CardHead title="Facebook Page" sub={`Last ${fb.days} days, from Meta`} />
          <div className="p-5"><Rows empty="Meta did not give Facebook numbers. Reconnect Meta with the Page insights permission." rows={fb.numbers.filter((x) => x.value !== null).map((x) => ({ name: FB_NUMBERS[x.name as keyof typeof FB_NUMBERS], value: x.value ?? 0 }))} /></div>
        </Card>
      )}
      <Card><CardHead title="Instagram against Facebook" sub={`${range.label}, from your saved posts`} />
        <div className="overflow-x-auto"><table className="w-full min-w-[480px]"><thead><tr className="border-b border-line"><th className="th" /><th className="th text-right">Instagram</th><th className="th text-right">Facebook</th></tr></thead>
          <tbody className="divide-y divide-line">{([['Posts', a.posts, b.posts], ['Views', a.views, b.views], ['Views of each post', a.posts ? Math.round(a.views / a.posts) : 0, b.posts ? Math.round(b.views / b.posts) : 0], ['Likes', a.likes, b.likes], ['Comments', a.comments, b.comments], ['Shares', a.shares, b.shares], ['Saves', a.saves, b.saves]] as [string, number, number][]).map(([label, x, y]) => <tr key={label}><td className="td">{label}</td><td className="td text-right tabular-nums">{x.toLocaleString('en-US')}</td><td className="td text-right tabular-nums">{y.toLocaleString('en-US')}</td></tr>)}
            <tr><td className="td">Engagement of the views</td><td className="td text-right tabular-nums">{rate(a)}</td><td className="td text-right tabular-nums">{rate(b)}</td></tr></tbody></table></div>
      </Card>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card><CardHead title="Best day to post" sub="Views of a post, on average" /><div className="p-5"><Rows empty="No posts in these dates" rows={cmp.weekdays} /></div></Card>
        <Card><CardHead title="Best hour to post" sub="Views of a post, on average (Cairo time)" /><div className="p-5"><Rows empty="No posts in these dates" rows={cmp.hours} /></div></Card>
        <Card><CardHead title="Which kind of post wins" sub="Views of a post, on average" /><div className="p-5"><Rows empty="No posts in these dates" rows={cmp.kinds} /></div></Card>
      </div>
    </>
  );
}

async function Agents({ range }: P) {
  const a = await agentStats(range), runs = a.runs.reduce((n, x) => n + x.runs, 0), failed = a.runs.reduce((n, x) => n + x.failed, 0), did = a.actions.reduce((n, x) => n + x.value, 0), you = a.who.find((w) => w.name === 'user')?.value ?? 0;
  return (
    <>
      <Stats>
        <Stat label="Things agents did" value={did} hint={did + you ? `${Math.round((did / (did + you)) * 100)}% of all the work in the CRM` : undefined} /><Stat label="Done by people" value={you} />
        <Stat label="Agent runs" value={runs} /><Stat label="Failed runs" value={failed} tone={failed ? 'warn' : 'default'} hint={runs ? `${Math.round((failed / runs) * 100)}% of the runs` : undefined} />
      </Stats>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card><CardHead title="Agent work over time" sub={range.label} /><div className="p-5"><Columns label="Agent actions over time" points={a.points} series={[{ key: 'agents', name: 'Actions' }]} /></div></Card>
        <Card><CardHead title="Who did what" sub={range.label} /><div className="p-5"><Rows rows={a.actions} /></div></Card>
      </div>
      <Card><CardHead title="Runs" sub="Longer jobs that agents start" right={<Link href="/agents" className="btn-ghost btn-sm">Agent hub</Link>} />
        {!a.runs.length ? <Empty title="No runs in these dates" /> : <div className="overflow-x-auto"><table className="w-full min-w-[520px]"><thead><tr className="border-b border-line"><th className="th">Agent</th><th className="th text-right">Runs</th><th className="th text-right">Worked</th><th className="th text-right">Failed</th><th className="th text-right">Time for one</th><th className="th">Last</th></tr></thead>
          <tbody className="divide-y divide-line">{a.runs.map((x) => <tr key={x.agent}><td className="td">{word(x.agent)}</td><td className="td text-right tabular-nums">{x.runs}</td><td className="td text-right tabular-nums">{x.ok}</td><td className="td text-right tabular-nums">{x.failed ? <Tag tone="red">{x.failed}</Tag> : 0}</td><td className="td text-right tabular-nums">{x.seconds === null ? '—' : x.seconds < 90 ? `${x.seconds} s` : `${Math.round(x.seconds / 60)} min`}</td><td className="td whitespace-nowrap text-xs text-white/60">{fmtDate(x.last)}</td></tr>)}</tbody></table></div>}
      </Card>
    </>
  );
}
