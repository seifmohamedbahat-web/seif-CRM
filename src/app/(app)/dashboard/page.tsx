import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { sql } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { funnel } from '@/lib/agents/analytics';
import { Card, CardHead, Empty, PageHeader, Tag, Stat, StatusTag } from '@/components/ui';
import { FollowupButtons } from '@/components/work-ui';
import { Bars, Funnel } from '@/components/charts';
import { fmtDate, sums, timeAgo } from '@/lib/util';
import { activeProvider } from '@/lib/llm';

export const metadata = { title: 'Dashboard' };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const me = await requireUser();
  const { denied } = await searchParams;
  const r = me.role;
  const seeLeads = can(r, 'leads') && r !== 'client_builder';
  const seeMoney = can(r, 'money', 'full');
  const provider = activeProvider();

  const [f, days, hot, pending, acts, runs, rev, mtg, todo] = await Promise.all([
    seeLeads ? funnel() : null,
    seeLeads ? sql`select to_char(d::date, 'DD Mon') label, coalesce(count(c.id), 0)::int value from generate_series(now()::date - 13, now()::date, '1 day') d left join companies c on c.created_at::date = d::date group by d order by d` : [],
    seeLeads ? sql`select c.id, c.name, c.status, d.views from demos d join companies c on c.id = d.company_id where d.views >= 2 order by d.views desc, d.last_viewed_at desc limit 5` : [],
    can(r, 'messages') ? sql`select m.id, c.id cid, c.name, m.channel, m.step, left(m.body, 110) body from messages m join companies c on c.id = m.company_id where m.status = 'draft' and m.direction = 'out' order by m.created_at desc limit 5` : [],
    can(r, 'team', 'full') ? sql`select actor_type, actor, action, created_at from activity_log order by created_at desc limit 8` : [],
    can(r, 'agents') ? sql`select agent, status, output, started_at from agent_runs order by started_at desc limit 4` : [],
    seeMoney ? sql`select (select json_agg(x) from (select currency, sum(amount)::float total from payments where paid_at > now() - interval '30 days' group by 1) x) m30, (select json_agg(x) from (select currency, sum(amount)::float total from payments group by 1) x) total` : [{ m30: null, total: null }],
    can(r, 'messages') ? sql`select count(*)::int n from meetings where starts_at > now() and not cancelled` : [{ n: 0 }],
    can(r, 'leads', 'edit') ? sql`select f.id, f.title, f.due_at, f.due_at < now() late, f.company_id, c.name from followups f left join companies c on c.id = f.company_id where f.done_at is null and f.due_at < now() + interval '24 hours' order by f.due_at limit 6` : [],
  ]);
  const [today] = seeLeads ? await sql`select (select count(*)::int from companies where created_at > now() - interval '24 hours') leads, (select count(*)::int from messages where direction='out' and status='sent' and sent_at > now() - interval '24 hours') sent` : [{ leads: 0, sent: 0 }];

  const [{ asking }] = can(r, 'team', 'full') ? await sql`select count(*)::int asking from users where status = 'pending'` : [{ asking: 0 }];

  return (
    <>
      <PageHeader title="Dashboard" />
      {asking > 0 && <Link href="/settings/team" className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 px-4 py-3 text-sm text-amber-100 hover:bg-amber-500/5"><span>{asking === 1 ? 'Someone is' : `${asking} people are`} asking for an account. Approve or decline in Team and roles.</span><ArrowRight className="h-4 w-4 shrink-0" /></Link>}
      {denied && <div className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">Your role ({r.replace('_', ' ')}) can&apos;t open that page.</div>}
      {provider === 'template' && can(r, 'team', 'full') && (
        <Link href="/settings/connections" className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-blue-500/25 bg-blue-500/[0.07] px-4 py-3 text-sm text-blue-100 transition hover:bg-blue-500/10">
          <span><b>No AI is connected yet.</b> Agents are using built-in templates. Paste a Claude, Gemini or ChatGPT key in Connections to turn on real writing, chat and voice.</span>
          <ArrowRight className="h-4 w-4 shrink-0" />
        </Link>
      )}

      {seeLeads && f && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Leads" value={f.leads} hint={`+${today.leads} in 24h`} />
            <Stat label="Emails sent (24h)" value={today.sent} hint={`${f.sent} ${f.sent === 1 ? 'lead' : 'leads'} contacted total`} />
            <Stat label="Replies" value={f.replies} tone={f.replies ? 'good' : 'default'} hint={f.sent ? `${Math.round((f.replies / f.sent) * 100)}% reply rate` : 'no sends yet'} />
            <Stat label="Meetings ahead" value={mtg[0].n} tone={mtg[0].n ? 'good' : 'default'} hint={`${f.meetings} booked all-time`} />
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHead title="Sales funnel" />
              <div className="p-5"><Funnel stages={[{ label: 'Leads', value: f.leads }, { label: 'Demos built', value: f.demos }, { label: 'Contacted', value: f.sent }, { label: 'Replies', value: f.replies }, { label: 'Meetings', value: f.meetings }, { label: 'Deposits', value: f.deposits }]} /></div>
            </Card>
            <Card className="lg:col-span-2">
              <CardHead title="New leads" sub="Last 14 days" />
              <div className="p-5"><Bars data={days as unknown as { label: string; value: number }[]} /></div>
            </Card>
          </div>
        </>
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
        {seeMoney && (
          <Card>
            <CardHead title="Finances" right={<Link href="/finances" className="btn-ghost btn-sm">Open <ArrowRight className="h-3 w-3" /></Link>} />
            <div className="grid grid-cols-2 gap-4 p-5">
              <div><div className="text-xs text-white/60">Last 30 days</div><div className="mt-2 text-2xl font-semibold tabular-nums">{sums(rev[0].m30, '0 EGP')}</div></div>
              <div><div className="text-xs text-white/60">All-time</div><div className="mt-2 text-2xl font-semibold tabular-nums">{sums(rev[0].total, '0 EGP')}</div></div>
            </div>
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
