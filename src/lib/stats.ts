// The numbers of the CRM. One question per function, always for the dates you choose.
import { look as sql } from './db';
import type { SiteKind } from './payments';
import { inPounds, rates } from './fx';
import { income, type MoneyFrom } from './income';
import { bucketOf, within } from './period';
import { buckets, type Range } from './range';
import { TZ } from './util';

export type Sum = { currency: string; total: number };
export type Slice = { name: string; value: number };
type Dates = Pick<Range, 'from' | 'to'>;
export const rate = (part: number, all: number) => (all ? Math.round((part / all) * 100) : 0);
const median = (n: number[]) => { const s = [...n].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
function addUp(list: (Sum[] | null)[]): Sum[] {
  const t: Record<string, number> = {};
  for (const s of list) for (const x of s ?? []) t[x.currency] = (t[x.currency] ?? 0) + Number(x.total);
  return Object.entries(t).map(([currency, total]) => ({ currency, total })).sort((a, b) => b.total - a.total);
}

// ───── Outreach ─────
export type Written = {
  company_id: string; name: string; /** The first message. */ at: Date; channel: string; subject: string | null; touches: number; steps: number[]; times: Date[];
  industry: string | null; city: string | null; country: string | null; language: string; source: string; client: boolean; unsubscribed: boolean;
  opened: boolean; replied_at: Date | null; interested: boolean; meeting: boolean; bounced: boolean; paid: Sum[] | null;
};
/** Every lead you first wrote to in these dates, and what became of it since, also after these dates. */
export async function cohort(r: Dates): Promise<Written[]> {
  return (await sql`with f as (
      select m.company_id, min(m.sent_at) at, (array_agg(m.channel order by m.sent_at, m.step))[1] channel, (array_agg(m.subject order by m.sent_at, m.step))[1] subject, count(*)::int touches,
        array_agg(m.step order by m.sent_at, m.step) steps, array_agg(m.sent_at order by m.sent_at, m.step) times
      from messages m where m.direction = 'out' and m.status = 'sent' and m.sent_at is not null group by 1)
    select f.*, c.name, c.industry, c.city, c.country, c.language, c.source, c.is_client client, c.unsubscribed,
      exists (select 1 from demos d where d.company_id = c.id and d.last_viewed_at >= f.at) opened,
      (select min(i.created_at) from messages i where i.company_id = c.id and i.direction = 'in' and i.created_at >= f.at and i.reply_class is distinct from 'out_of_office') replied_at,
      exists (select 1 from messages i where i.company_id = c.id and i.direction = 'in' and i.created_at >= f.at and i.reply_class = 'interested') interested,
      exists (select 1 from meetings t where t.company_id = c.id and not t.cancelled and t.created_at >= f.at) meeting,
      exists (select 1 from contacts k join suppression s on s.email = lower(k.email) where k.company_id = c.id and s.reason = 'bounced') bounced,
      (select json_agg(x) from (select currency, sum(amount)::float total from payments p where p.company_id = c.id and p.paid_at >= f.at group by 1) x) paid
    from f join companies c on c.id = f.company_id where ${within('f.at', r)} order by f.at`) as unknown as Written[];
}
export type Conversion = ReturnType<typeof conversion>;
export function conversion(rows: Written[]) {
  const n = (f: (r: Written) => unknown) => rows.filter(f).length, contacted = rows.length;
  const opened = n((r) => r.opened), replied = n((r) => r.replied_at), interested = n((r) => r.interested), meetings = n((r) => r.meeting), clients = n((r) => r.client), bounced = n((r) => r.bounced), unsubscribed = n((r) => r.unsubscribed);
  return {
    contacted, opened, replied, interested, meetings, clients, bounced, unsubscribed,
    openRate: rate(opened, contacted), replyRate: rate(replied, contacted), interestedRate: rate(interested, contacted), meetingRate: rate(meetings, contacted), clientRate: rate(clients, contacted), bounceRate: rate(bounced, contacted), unsubscribeRate: rate(unsubscribed, contacted),
    /** The middle one, so that a single late answer does not change it. */
    replyHours: median(rows.flatMap((r) => (r.replied_at ? [Math.round((r.replied_at.getTime() - r.at.getTime()) / 36e4) / 10] : []))),
    touches: contacted ? Math.round((rows.reduce((x, r) => x + r.touches, 0) / contacted) * 10) / 10 : 0, paid: addUp(rows.map((r) => r.paid)),
  };
}
/** The same numbers for each industry, city, channel… The biggest group first. */
export function splitBy(rows: Written[], by: (r: Written) => string | null) {
  return Object.entries(Object.groupBy(rows, (r) => by(r)?.trim() || 'Not set')).map(([name, g]) => ({ name, ...conversion(g!) })).sort((a, b) => b.contacted - a.contacted || b.replied - a.replied);
}
/** First message, first follow-up… An answer belongs to the last message before it. */
export function bySteps(rows: Written[]) {
  const steps = [...new Set(rows.flatMap((r) => r.steps))].sort((a, b) => a - b);
  const answered = rows.flatMap((r) => (r.replied_at ? [r.steps[r.times.findLastIndex((t) => t <= r.replied_at!)]] : []));
  return steps.map((step) => { const sent = rows.filter((r) => r.steps.includes(step)).length, replies = answered.filter((s) => s === step).length; return { step, sent, replies, rate: rate(replies, sent) }; });
}
export const weekday = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'long', timeZone: TZ });
/** Messages that went out and answers that came in, whoever they belong to. */
export async function mailStats(r: Range) {
  const [[n], points] = await Promise.all([
    sql`select count(*) filter (where direction = 'out' and status = 'sent' and ${within('sent_at', r)})::int sent, count(*) filter (where direction = 'in' and ${within('created_at', r)})::int answers,
      count(*) filter (where direction = 'out' and status = 'failed' and ${within('created_at', r)})::int failed, count(*) filter (where direction = 'out' and status in ('draft', 'approved'))::int waiting, min(sent_at) first from messages`,
    sql`select k, sum(sent)::int sent, sum(answers)::int answers from (
      select ${bucketOf('sent_at', r.step)} k, count(*) sent, 0 answers from messages where direction = 'out' and status = 'sent' and ${within('sent_at', r)} group by 1
      union all select ${bucketOf('created_at', r.step)}, 0, count(*) from messages where direction = 'in' and ${within('created_at', r)} group by 1) x group by 1`,
  ]);
  const at = new Map(points.map((p) => [p.k as string, p]));
  return { ...(n as unknown as { sent: number; answers: number; failed: number; waiting: number }), points: buckets(r, day(n.first)).map((b) => ({ ...b, values: { sent: Number(at.get(b.key)?.sent ?? 0), answers: Number(at.get(b.key)?.answers ?? 0) } })) };
}
const day = (d: Date | null) => (d ? d.toLocaleDateString('sv-SE', { timeZone: TZ }) : null);

// ───── Money ─────
/** Everything in Egyptian pounds at today's rates. A currency without a rate is left out and named in `missing`. */
export async function moneyStats(r: Range) {
  const [fx, now, before, points, clients, methods, spent, spentBefore, categories, [f]] = await Promise.all([
    rates(),
    sql`select source, currency, sum(amount)::float total, count(*)::int n from ${income()} i where ${within('i.at', r)} group by 1, 2`,
    r.prev ? sql`select source, currency, sum(amount)::float total from ${income()} i where ${within('i.at', r.prev)} group by 1, 2` : [],
    sql`select ${bucketOf('i.at', r.step)} k, source, currency, sum(amount)::float total from ${income()} i where ${within('i.at', r)} group by 1, 2, 3`,
    sql`select c.id, c.name, i.currency, sum(i.amount)::float total from ${income()} i join companies c on c.id = i.company_id where ${within('i.at', r)} group by 1, 2, 3`,
    sql`select method, currency, sum(amount)::float total from ${income()} i where method is not null and ${within('i.at', r)} group by 1, 2`,
    sql`select ${bucketOf('spent_at', r.step)} k, currency, sum(amount)::float total from expenses where ${within('spent_at', r)} group by 1, 2`,
    r.prev ? sql`select currency, sum(amount)::float total from expenses where ${within('spent_at', r.prev)} group by 1` : [],
    sql`select category, currency, sum(amount)::float total from expenses where ${within('spent_at', r)} group by 1, 2`,
    sql`select least((select min(at) from ${income()} i), (select min(spent_at) from expenses)) first`,
  ]);
  const missing = new Set<string>();
  const egp = (rows: Iterable<Record<string, unknown>>) => { let n = 0; for (const x of rows) { const v = inPounds(Number(x.total), String(x.currency), fx.rates); if (v === null) missing.add(String(x.currency)); else n += v; } return Math.round(n * 100) / 100; };
  const group = (rows: Iterable<Record<string, unknown>>, key: string) => Object.entries(Object.groupBy(rows, (x) => String(x[key]))).map(([name, g]) => ({ name, id: g![0].id as string | undefined, total: egp(g!) })).sort((a, b) => b.total - a.total);
  const total = egp(now), was = egp(before), out = egp(spent), count = now.reduce((n, x) => n + x.n, 0);
  const sources = (Object.keys({ ...Object.groupBy(now, (x) => x.source), ...Object.groupBy(before, (x) => x.source) }) as MoneyFrom[]).map((source) => {
    const mine = now.filter((x) => x.source === source), t = egp(mine);
    return { source, total: t, before: egp(before.filter((x) => x.source === source)), share: rate(t, total), count: mine.reduce((n, x) => n + x.n, 0), each: addUp([mine as unknown as Sum[]]) };
  }).filter((s) => s.total || s.before).sort((a, b) => b.total - a.total);
  return {
    total, before: was, sources, spent: out, spentBefore: egp(spentBefore), profit: Math.round((total - out) * 100) / 100, margin: total ? Math.round(((total - out) / total) * 100) : null, count, average: count ? Math.round(total / count) : 0,
    points: buckets(r, day(f.first)).map((b) => ({ ...b, values: Object.fromEntries(group(points.filter((p) => p.k === b.key), 'source').map((x) => [x.name, x.total])) as Partial<Record<MoneyFrom, number>>, spent: egp(spent.filter((p) => p.k === b.key)) })),
    clients: group(clients, 'id').map((c) => ({ ...c, name: clients.find((x) => x.id === c.name)!.name as string })), methods: group(methods, 'method'), categories: group(categories, 'category'),
    missing: [...missing].sort(), rates: fx.rates, date: fx.date,
  };
}

// ───── Deals ─────
/** A deal is a website you offered, build or delivered, with its own price. */
export async function dealStats(r: Dates, kind?: SiteKind) {
  const only = kind ? sql`kind = ${kind}` : sql`true`;
  const [[n], offered, left, average] = await Promise.all([
    sql`select count(*) filter (where status = 'offer')::int offers, count(*) filter (where status in ('in_progress', 'review'))::int active, count(*) filter (where status not in ('offer', 'lost') and ${within('created_at', r)})::int won,
      count(*) filter (where status = 'lost' and ${within('closed_at', r)})::int lost, count(*) filter (where status in ('in_progress', 'review') and due_at < (now() at time zone ${TZ})::date)::int late,
      count(*) filter (where ${within('delivered_at', r)})::int delivered, round(avg(extract(epoch from delivered_at - created_at) / 86400) filter (where ${within('delivered_at', r)}))::int days from client_projects where ${only}`,
    sql`select currency, sum(price)::float total from client_projects where status = 'offer' and price > 0 and ${only} group by 1`,
    sql`select currency, sum(greatest(price - paid, 0))::float total from (select p.currency, p.price, coalesce((select sum(amount) from payments y where y.project_id = p.id and y.currency = p.currency), 0) paid from client_projects p where p.status not in ('offer', 'lost') and p.price > 0 and ${only}) x group by 1 having sum(greatest(price - paid, 0)) > 0`,
    sql`select currency, round(avg(price))::float total from client_projects where status not in ('offer', 'lost') and price > 0 and ${only} and ${within('created_at', r)} group by 1`,
  ]);
  const plain = (x: Iterable<unknown>) => [...x].map((y) => ({ ...(y as Sum) }));
  return { ...(n as unknown as { offers: number; active: number; won: number; lost: number; late: number; delivered: number; days: number | null }), winRate: n.won + n.lost ? rate(n.won, n.won + n.lost) : null, offered: plain(offered), left: plain(left), average: plain(average) };
}

// ───── The rest ─────
const slices = (rows: Iterable<unknown>) => [...rows].map((x) => ({ ...(x as Slice) }));
export async function leadStats(r: Range) {
  const by = (column: string) => sql`select coalesce(nullif(trim(${sql(column)}), ''), 'Not set') name, count(*)::int value from companies where ${within('created_at', r)} group by 1 order by 2 desc limit 12`;
  const [[n], points, sources, industries, cities, statuses] = await Promise.all([
    sql`select count(*) filter (where ${within('c.created_at', r)})::int added, count(*) filter (where ${within('c.created_at', r)} and exists (select 1 from contacts k where k.company_id = c.id and k.email is not null))::int email,
      count(*) filter (where ${within('c.created_at', r)} and (c.phone is not null or c.whatsapp is not null))::int phone, count(*) filter (where ${within('c.created_at', r)} and not c.has_website)::int nosite,
      count(*)::int all, count(*) filter (where c.is_client)::int clients, min(c.created_at) first from companies c`,
    sql`select ${bucketOf('created_at', r.step)} k, count(*)::int n from companies where ${within('created_at', r)} group by 1`,
    by('source'), by('industry'), by('city'), sql`select status name, count(*)::int value from companies where not is_client group by 1 order by 2 desc`,
  ]);
  const at = new Map(points.map((p) => [p.k as string, p.n as number]));
  return {
    added: n.added as number, all: n.all as number, clients: n.clients as number, withEmail: rate(n.email, n.added), withPhone: rate(n.phone, n.added), noSite: rate(n.nosite, n.added), sources: slices(sources), industries: slices(industries), cities: slices(cities), statuses: slices(statuses),
    points: buckets(r, day(n.first)).map((b) => ({ ...b, values: { leads: at.get(b.key) ?? 0 } })),
  };
}
export async function meetingStats(r: Range) {
  const past = sql`coalesce(ends_at, starts_at) <= now()`;
  const [[n], points] = await Promise.all([
    sql`select count(*)::int booked, count(*) filter (where not cancelled and attended is distinct from false and ${past})::int held, count(*) filter (where not cancelled and attended = false)::int "noShow", count(*) filter (where cancelled)::int cancelled,
      count(*) filter (where not cancelled and not ${past})::int ahead, count(*) filter (where source = 'cal.com')::int cal, count(distinct company_id)::int leads, (select min(starts_at) from meetings) first from meetings where ${within('starts_at', r)}`,
    sql`select ${bucketOf('starts_at', r.step)} k, count(*) filter (where not cancelled and attended is distinct from false)::int held, count(*) filter (where cancelled or attended = false)::int lost from meetings where ${within('starts_at', r)} group by 1`,
  ]);
  const at = new Map(points.map((p) => [p.k as string, p]));
  return {
    ...(n as unknown as { booked: number; held: number; noShow: number; cancelled: number; ahead: number; cal: number; leads: number }), showRate: n.held + n.noShow ? rate(n.held, n.held + n.noShow) : null,
    points: buckets(r, day(n.first)).map((b) => ({ ...b, values: { held: Number(at.get(b.key)?.held ?? 0), lost: Number(at.get(b.key)?.lost ?? 0) } })),
  };
}
export const meetingsAhead = async () => (await sql`select count(*)::int n from meetings where not cancelled and coalesce(ends_at, starts_at) > now()`)[0].n as number;
export async function followupStats(r: Dates) {
  const [n] = await sql`select count(*)::int due, count(done_at)::int done, count(*) filter (where done_at is null and due_at < now())::int late, count(*) filter (where done_at <= due_at)::int "inTime" from followups where ${within('due_at', r)}`;
  return { due: n.due as number, done: n.done as number, late: n.late as number, onTime: rate(n.inTime, n.due) };
}
export async function proposalStats(r: Dates) {
  const [[n], platforms] = await Promise.all([
    sql`select count(*)::int written, count(*) filter (where status <> 'draft')::int sent, count(*) filter (where status in ('replied', 'won'))::int replied, count(*) filter (where status = 'won')::int won from proposals where ${within('created_at', r)}`,
    sql`select platform name, count(*)::int value from proposals where ${within('created_at', r)} group by 1 order by 2 desc`,
  ]);
  return { ...(n as unknown as { written: number; sent: number; replied: number; won: number }), replyRate: rate(n.replied, n.sent), winRate: rate(n.won, n.sent), platforms: slices(platforms) };
}
export async function contentStats(r: Range) {
  const [[n], top, platforms, followers, [mine]] = await Promise.all([
    sql`select count(*)::int posts, coalesce(sum(views), 0)::float views, coalesce(sum(coalesce(likes, 0) + coalesce(comments, 0) + coalesce(shares, 0) + coalesce(saves, 0)), 0)::float acts from social_posts where ${within('posted_at', r)}`,
    sql`select platform, title, url, views::float, likes::float, comments::float, posted_at from social_posts where ${within('posted_at', r)} order by views desc nulls last limit 8`,
    sql`select platform name, coalesce(sum(views), 0)::float value, count(*)::int posts from social_posts where ${within('posted_at', r)} group by 1 order by 2 desc`,
    sql`select platform, to_char(date, 'YYYY-MM-DD') d, followers from social_stats where followers is not null and ${within('date', r)} order by date`,
    sql`select count(*) filter (where status = 'published' and ${within('published_at', r)})::int published, count(*) filter (where status in ('written', 'designed'))::int waiting, count(*) filter (where status = 'approved')::int approved from posts`,
  ]);
  return {
    posts: n.posts as number, views: n.views as number, engagement: n.views ? Math.round((n.acts / n.views) * 1000) / 10 : 0, ...(mine as unknown as { published: number; waiting: number; approved: number }),
    top: top.map((x) => ({ ...x })) as unknown as { platform: string; title: string | null; url: string | null; views: number | null; likes: number | null; comments: number | null; posted_at: Date }[],
    platforms: platforms.map((x) => ({ ...x })) as unknown as (Slice & { posts: number })[],
    followers: Object.entries(Object.groupBy(followers, (x) => x.platform as string)).map(([platform, g]) => ({ platform, now: g!.at(-1)!.followers as number, grew: (g!.at(-1)!.followers - g![0].followers) as number, points: g!.map((x) => ({ x: x.d as string, y: x.followers as number })) })),
  };
}
export async function agentStats(r: Range) {
  const [runs, actions, people, points, [f]] = await Promise.all([
    sql`select agent, count(*)::int runs, count(*) filter (where status = 'succeeded')::int ok, count(*) filter (where status = 'failed')::int failed, round(avg(extract(epoch from finished_at - started_at)) filter (where status = 'succeeded'))::int seconds, max(started_at) last from agent_runs where ${within('started_at', r)} group by 1 order by 2 desc`,
    sql`select coalesce(actor, 'Agent') name, count(*)::int value from activity_log where actor_type = 'agent' and ${within('created_at', r)} group by 1 order by 2 desc limit 12`,
    sql`select actor_type name, count(*)::int value from activity_log where ${within('created_at', r)} group by 1 order by 2 desc`,
    sql`select ${bucketOf('created_at', r.step)} k, count(*)::int n from activity_log where actor_type = 'agent' and ${within('created_at', r)} group by 1`,
    sql`select min(created_at) first from activity_log`,
  ]);
  const at = new Map(points.map((p) => [p.k as string, p.n as number]));
  return {
    runs: runs.map((x) => ({ ...x })) as unknown as { agent: string; runs: number; ok: number; failed: number; seconds: number | null; last: Date }[], actions: slices(actions), who: slices(people),
    points: buckets(r, day(f.first)).map((b) => ({ ...b, values: { agents: at.get(b.key) ?? 0 } })),
  };
}

// ───── In words ─────
const ENOUGH = 5; // a rate of fewer leads than this says nothing
/** What is worth knowing or doing, from the numbers themselves. */
export function standsOut(o: { rows: Written[]; deals?: { late: number } | null; followups?: { late: number } | null; /** Consultations nobody marked as held or no-show. */ unmarked?: number }): { text: string; href?: string }[] {
  const out: { text: string; href?: string }[] = [], all = conversion(o.rows), s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (o.deals?.late) out.push({ text: `${s(o.deals.late, 'site is', 'sites are')} late`, href: '/projects' });
  if (o.followups?.late) out.push({ text: `${s(o.followups.late, 'follow-up is', 'follow-ups are')} late`, href: '/followups' });
  if (o.unmarked) out.push({ text: `${s(o.unmarked, 'call has', 'calls have')} no result yet. Say who came`, href: '/consultations' });
  const best = (what: string, by: (r: Written) => string | null, name = (n: string) => n) => {
    const g = splitBy(o.rows, by).filter((x) => x.name !== 'Not set' && x.contacted >= ENOUGH).sort((a, b) => b.replied / b.contacted - a.replied / a.contacted);
    if (g.length > 1 && g[0].replyRate > all.replyRate) out.push({ text: `${what}: ${name(g[0].name)}. ${g[0].replyRate}% answered (${g[0].replied} of ${g[0].contacted}), the average is ${all.replyRate}%`, href: '/analytics?tab=outreach' });
  };
  best('Best industry', (r) => r.industry); best('Best city', (r) => r.city); best('Best day to write', (r) => weekday(r.at)); best('Best channel', (r) => r.channel);
  if (all.contacted >= ENOUGH && all.bounceRate >= 5) out.push({ text: `${all.bounceRate}% of the addresses do not exist. More than 5% hurts your Gmail`, href: '/outreach' });
  if (all.contacted >= 20 && !all.replied) out.push({ text: `Nobody of ${all.contacted} answered. Change the first line or the subject`, href: '/analytics?tab=outreach' });
  return out;
}
