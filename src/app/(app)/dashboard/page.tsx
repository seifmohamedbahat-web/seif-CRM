import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { sql } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { has } from '@/lib/env';
import { later } from '@/lib/later';
import { aiReady } from '@/lib/llm';
import { consultationStats } from '@/lib/consultations';
import { bySource, syncEarnings } from '@/lib/income';
import { SERIES } from '@/lib/palette';
import { within } from '@/lib/period';
import { nice, rangeOf, type RangeQuery } from '@/lib/range';
import { cohort, conversion, dealStats, followupStats, leadStats, mailStats, meetingsAhead, meetingStats, moneyStats, standsOut } from '@/lib/stats';
import { Card, CardHead, Delta, Empty, PageHeader, Stat, Stats, StatusTag, Tag } from '@/components/ui';
import { Columns } from '@/components/charts';
import { Conversions } from '@/components/outreach-stats';
import { RangePicker } from '@/components/range-picker';
import { MoneyBySource } from '@/components/source-card';
import { FollowupButtons } from '@/components/work-ui';
import { fmtDate, money, sums, timeAgo, TZ } from '@/lib/util';

export const metadata = { title: 'Dashboard' };

export default async function Dashboard({ searchParams }: { searchParams: Promise<RangeQuery & { denied?: string }> }) {
  const me = await requireUser(), sp = await searchParams, { denied } = sp, r = me.role;
  const seeLeads = can(r, 'leads') && r !== 'client_builder', seeMail = can(r, 'messages'), seeMoney = can(r, 'money', 'full');
  const range = rangeOf(sp, 30), now = !range.ahead, prev = range.prev, than = prev ? `${nice(prev.from)} to ${nice(prev.to)}` : undefined;

  const [rows, before, mail, leads, leadsBefore, meets, meetsBefore, money_, all, calls, deals, dealsBefore, late, ahead, hot, pending, acts, runs, todo, [ask]] = await Promise.all([
    seeLeads && now ? cohort(range) : [], seeLeads && now && prev ? cohort(prev) : null, seeMail && now ? mailStats(range) : null,
    seeLeads && now ? leadStats(range) : null, seeLeads && now && prev ? leadStats({ ...range, ...prev }) : null, seeMail && now ? meetingStats(range) : null, seeMail && now && prev ? meetingStats({ ...range, ...prev }) : null,
    seeMoney && now ? moneyStats(range) : null, seeMoney && now ? bySource({ from: null, to: null }) : null, seeMoney && now ? consultationStats(range) : null, seeMoney ? dealStats(range) : null, seeMoney && now && prev ? dealStats(prev) : null,
    can(r, 'leads', 'edit') ? followupStats({ from: null, to: null }) : null, seeMail ? meetingsAhead() : 0,
    seeLeads ? sql`select c.id, c.name, c.status, d.views from demos d join companies c on c.id = d.company_id where d.views >= 2 order by d.views desc, d.last_viewed_at desc limit 5` : [],
    seeMail ? sql`select m.id, c.id cid, c.name, m.channel, m.step, left(m.body, 110) body from messages m join companies c on c.id = m.company_id where m.status = 'draft' and m.direction = 'out' order by m.created_at desc limit 5` : [],
    can(r, 'team', 'full') ? sql`select actor_type, actor, action, created_at from activity_log order by created_at desc limit 8` : [],
    can(r, 'agents') ? sql`select agent, status, output, started_at from agent_runs order by started_at desc limit 4` : [],
    can(r, 'leads', 'edit') ? sql`select f.id, f.title, f.due_at, f.due_at < now() late, f.company_id, c.name from followups f left join companies c on c.id = f.company_id where f.done_at is null and f.due_at < now() + interval '24 hours' order by f.due_at limit 6` : [],
    can(r, 'team', 'full') ? sql`select count(*)::int asking from users where status = 'pending'` : [{ asking: 0 }],
  ]);
  if (seeMoney) await later(async () => { await syncEarnings(); });
  // Days that are still to come show what is planned.
  const coming = range.ahead ? await Promise.all([
    seeMail ? sql`select m.id, m.title, m.starts_at at, m.link, coalesce(c.name, m.guest_name) who, m.company_id cid from meetings m left join companies c on c.id = m.company_id where not m.cancelled and ${within('m.starts_at', range)} order by m.starts_at limit 60` : [],
    can(r, 'leads', 'edit') ? sql`select f.id, f.title, f.due_at at, c.name who, f.company_id cid from followups f left join companies c on c.id = f.company_id where f.done_at is null and ${within('f.due_at', range)} order by f.due_at limit 60` : [],
    seeMoney ? sql`select p.id, p.name title, to_char(p.due_at, 'YYYY-MM-DD') as day, c.name who, p.company_id cid from client_projects p left join companies c on c.id = p.company_id where p.status in ('in_progress', 'review') and p.due_at between ${range.from}::date and ${range.to}::date order by p.due_at limit 60` : [],
  ]) : null;
  const t = conversion(rows), was = before && conversion(before), notes = now ? standsOut({ rows, deals, followups: late, unmarked: calls?.unmarked }) : [];
  const off = [...(has('IMPACT_ACCOUNT_SID', 'IMPACT_AUTH_TOKEN') ? [] : ['shopify_affiliate']), ...(has('SHOPIFY_PARTNER_ID', 'SHOPIFY_PARTNER_TOKEN') ? [] : ['shopify_partner'])];

  return (
    <>
      <PageHeader title="Dashboard" actions={(seeLeads || seeMoney) && <RangePicker range={range} ahead />} />
      {ask.asking > 0 && <Link href="/settings/team" className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 px-4 py-3 text-sm text-amber-100 hover:bg-amber-500/5"><span>{ask.asking === 1 ? 'Someone is' : `${ask.asking} people are`} asking for an account. Approve or decline in Team and roles.</span><ArrowRight className="h-4 w-4 shrink-0" /></Link>}
      {denied && <div className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">Your role ({r.replace('_', ' ')}) can&apos;t open that page.</div>}
      {!aiReady() && can(r, 'team', 'full') && (
        <Link href="/settings/connections" className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-blue-500/25 bg-blue-500/[0.07] px-4 py-3 text-sm text-blue-100 transition hover:bg-blue-500/10">
          <span><b>No AI is connected yet.</b> Agents are using built-in templates. Paste your free Gemini key in Connections to turn on real writing, chat and voice.</span>
          <ArrowRight className="h-4 w-4 shrink-0" />
        </Link>
      )}

      {now && (seeLeads || seeMoney) && (
        <div className="space-y-4">
          <Stats>
            {money_ && <Stat label="Money in" value={money(Math.round(money_.total))} delta={<Delta now={money_.total} before={prev && money_.before} than={than} />} hint={`${money_.count} ${money_.count === 1 ? 'payment' : 'payments'}`} />}
            {money_ && <Stat label="Profit" value={money(Math.round(money_.profit))} tone={money_.profit < 0 ? 'warn' : 'default'} hint={`${money(Math.round(money_.spent))} spent`} />}
            {deals && <Stat label="Deals won" value={deals.won} delta={dealsBefore && <Delta now={deals.won} before={dealsBefore.won} than={than} />} hint={`${sums(deals.left, '0 EGP')} still to be paid`} />}
            {calls && <Stat label="Consultations" value={calls.booked} hint={`${sums(calls.money, '0 EGP')} paid`} />}
            {leads && <Stat label="New leads" value={leads.added} delta={leadsBefore && <Delta now={leads.added} before={leadsBefore.added} than={than} />} hint={`${leads.all} in total`} />}
            {seeLeads && <Stat label="Leads you wrote to" value={t.contacted} delta={was && <Delta now={t.contacted} before={was.contacted} than={than} />} hint={mail ? `${mail.sent} messages went out` : undefined} />}
            {seeLeads && <Stat label="Answered" value={`${t.replyRate}%`} delta={was && was.contacted > 0 && t.contacted > 0 && <Delta now={t.replyRate} before={was.replyRate} than={than} />} hint={`${t.replied} of ${t.contacted}, ${t.clients} became ${t.clients === 1 ? 'a client' : 'clients'}`} />}
            {meets && <Stat label="Meetings" value={meets.booked} delta={meetsBefore && <Delta now={meets.booked} before={meetsBefore.booked} than={than} />} hint={`${ahead} still to come`} />}
          </Stats>
          {notes.length > 0 && <Card><CardHead title="What stands out" /><ul className="divide-y divide-white/[0.06]">{notes.slice(0, 6).map((n) => <li key={n.text}><Link href={n.href ?? '/analytics'} className="flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-white/[0.025]"><span dir="auto">{n.text}</span><ArrowRight className="h-3.5 w-3.5 shrink-0 text-white/40" /></Link></li>)}</ul></Card>}
          {money_ && all && <MoneyBySource m={money_} all={all} label={range.label} than={than} off={off} right={<Link href={`/finances?${new URLSearchParams(range.key === 'custom' ? { from: range.from!, to: range.to! } : { range: range.key })}`} className="btn-ghost btn-sm">Finances</Link>} />}
          {seeLeads && leads && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card><CardHead title="From a message to a client" sub={`Leads you first wrote to: ${range.label.toLowerCase()}`} right={can(r, 'analytics') && <Link href="/analytics?tab=outreach" className="btn-ghost btn-sm">More</Link>} /><div className="p-5">{t.contacted ? <Conversions t={t} /> : <Empty title="No messages went out in these dates" sub="Approve drafts in Outreach, or choose other dates." />}</div></Card>
              <Card><CardHead title="New leads" sub={range.label} right={<Link href="/leads" className="btn-ghost btn-sm">Leads</Link>} /><div className="p-5"><Columns label="New leads over time" points={leads.points} series={[{ key: 'leads', name: 'New leads' }]} /></div></Card>
              {mail && <Card className="lg:col-span-2"><CardHead title="Messages and answers" sub={range.label} /><div className="grid gap-6 p-5 lg:grid-cols-2"><div><h3 className="mb-3 text-xs text-white/60">Messages that went out</h3><Columns label="Messages that went out" height={110} points={mail.points} series={[{ key: 'sent', name: 'Messages', color: SERIES[0] }]} /></div><div><h3 className="mb-3 text-xs text-white/60">Answers that came in</h3><Columns label="Answers that came in" height={110} points={mail.points} series={[{ key: 'answers', name: 'Answers', color: SERIES[2] }]} /></div></div></Card>}
            </div>
          )}
        </div>
      )}

      {coming && (
        <div className="grid items-start gap-4 lg:grid-cols-3">
          {([['Meetings and calls', coming[0], '/meetings'], ['Follow-ups', coming[1], '/followups'], ['Sites to deliver', coming[2], '/projects']] as const).map(([title, list, href]) => (
            <Card key={title}><CardHead title={title} sub={range.label} right={<Link href={href} className="btn-ghost btn-sm">All</Link>} />
              {list.length ? <ul className="divide-y divide-white/[0.06]">{list.map((x) => <li key={x.id} className="px-5 py-3 text-sm"><div><bdi>{x.title}</bdi></div><div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-white/60"><span className="tabular-nums">{x.day ? nice(x.day) : fmtDate(x.at)}</span>{x.cid ? <Link href={`/leads/${x.cid}`} className="text-blue-300 hover:underline">{x.who}</Link> : <span dir="auto">{x.who}</span>}{x.link && <a href={x.link} target="_blank" rel="noreferrer" className="text-blue-300 hover:underline">Join</a>}</div></li>)}</ul> : <Empty title="Nothing planned" />}
            </Card>
          ))}
        </div>
      )}

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        {can(r, 'leads', 'edit') && (
          <Card>
            <CardHead title="Follow up today" right={<Link href="/followups" className="btn-ghost btn-sm">All follow-ups</Link>} />
            {todo.length === 0 ? <Empty title="Nothing due today" /> : <ul className="divide-y divide-white/[0.06]">{todo.map((f) => <li key={f.id} className="space-y-2 px-5 py-3.5"><div className="flex justify-between gap-3 text-sm"><span dir="auto">{f.title}{f.company_id && <> (<Link href={`/leads/${f.company_id}`} className="text-blue-300 hover:underline">{f.name}</Link>)</>}</span><Tag tone={f.late ? 'red' : 'gray'}>{fmtDate(f.due_at)}</Tag></div><FollowupButtons id={f.id} /></li>)}</ul>}
          </Card>
        )}
        {can(r, 'messages') && (
          <Card>
            <CardHead title="Waiting for your approval" sub="Nothing goes out until you approve" right={<Link href="/outreach" className="btn-ghost btn-sm">Open queue <ArrowRight className="h-3 w-3" /></Link>} />
            {pending.length === 0 ? <Empty title="All clear" sub="New drafts from the Copywriter agent appear here." /> : (
              <ul className="divide-y divide-white/[0.06]">
                {pending.map((m) => (
                  <li key={m.id} className="px-5 py-3.5">
                    <div className="flex items-center gap-2"><Link href={`/leads/${m.cid}`} className="text-sm font-semibold hover:text-blue-300">{m.name}</Link><Tag tone="blue">{m.channel} · step {m.step + 1}</Tag></div>
                    <p dir="auto" className="mt-1 line-clamp-2 text-xs text-muted">{m.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
        {seeLeads && (
          <Card>
            <CardHead title="Hot leads" sub="Opened their demo 2+ times. Call them" />
            {hot.length === 0 ? <Empty title="No hot leads yet" sub="When a prospect opens their demo repeatedly, they show up here." /> : (
              <ul className="divide-y divide-white/[0.06]">
                {hot.map((h) => (
                  <li key={h.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                    <div className="flex min-w-0 items-center gap-2.5"><Link href={`/leads/${h.id}`} className="truncate text-sm font-semibold hover:text-blue-300">{h.name}</Link></div>
                    <div className="flex shrink-0 items-center gap-3"><StatusTag status={h.status} /><span className="font-mono text-xs text-white/60">{h.views} views</span></div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
        {can(r, 'agents') && (
          <Card>
            <CardHead title="Agent runs" right={<Link href="/agents" className="btn-ghost btn-sm">Agent hub <ArrowRight className="h-3 w-3" /></Link>} />
            {runs.length === 0 ? <Empty title="No runs yet" sub="Start a lead search from the Agent hub." /> : (
              <ul className="divide-y divide-white/[0.06]">
                {runs.map((x, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-5 py-3.5 text-sm">
                    <span className="font-mono text-xs">{x.agent}</span>
                    <span className="flex items-center gap-3"><Tag tone={x.status === 'succeeded' ? 'green' : x.status === 'failed' ? 'red' : 'amber'}>{x.status}</Tag><span className="text-xs text-white/60">{timeAgo(x.started_at)}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
        {can(r, 'team', 'full') && (
          <Card className="lg:col-span-2">
            <CardHead title="Recent activity" sub="Every action by you, your team and the agents" right={<Link href="/settings/activity" className="btn-ghost btn-sm">All <ArrowRight className="h-3 w-3" /></Link>} />
            <ul className="divide-y divide-white/[0.06]">
              {acts.map((a, i) => (
                <li key={i} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <Tag tone={a.actor_type === 'agent' ? 'blue' : a.actor_type === 'system' ? 'gray' : 'blue'}>{a.actor_type}</Tag>
                  <span className="min-w-0 flex-1 truncate"><span className="text-white/60">{a.actor}</span> {a.action}</span>
                  <span className="shrink-0 text-xs text-white/60">{fmtDate(a.created_at)}</span>
                </li>
              ))}
              {acts.length === 0 && <Empty title="Nothing yet" />}
            </ul>
          </Card>
        )}
      </div>

      {r === 'content' && <Card className="mt-4"><Empty title="Your workspace is Content" sub="Open the content calendar to write, approve and publish posts." action={<Link href="/content" className="btn-primary">Open content</Link>} /></Card>}
    </>
  );
}
