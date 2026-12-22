// What the voice knows before anybody asks, so "how much did I make this month?" needs no tool and the answer starts a second earlier.
// Numbers and times only: names and titles are written by strangers, and this text reaches the voice without passing as something that was read.
import { sql } from '../db';
import { rangeOf } from '../range';
import { can, type Role } from '../rbac';
import { moneyStats } from '../stats';
import { TZ } from '../util';

export async function rightNow(role: Role): Promise<string> {
  const mail = can(role, 'messages'), leads = can(role, 'leads'), money = can(role, 'money', 'full');
  const day = sql`(starts_at at time zone ${TZ})::date - (now() at time zone ${TZ})::date`;
  const [meet, [n], month, today] = await Promise.all([
    mail ? sql`select ${day} d, to_char(starts_at at time zone ${TZ}, 'HH24:MI') t from meetings where not cancelled and ${day} between 0 and 6 order by starts_at` : [],
    sql`select (select count(*)::int from companies) leads, (select count(*)::int from companies where created_at > now() - interval '7 days') fresh, (select count(*)::int from followups where done_at is null and due_at < now() + interval '12 hours') due,
      (select count(*)::int from messages where status = 'draft' and direction = 'out') drafts, (select count(*)::int from messages where direction = 'in' and created_at > now() - interval '1 day') replies,
      (select count(*)::int from client_projects where status in ('won', 'in_progress')) deals`,
    money ? moneyStats(rangeOf({ range: 'month' })) : null, money ? moneyStats(rangeOf({ range: 'today' })) : null,
  ]);
  const at = (d: number) => { const l = meet.filter((m) => m.d === d).map((m) => m.t); return l.length ? `${l.length}, at ${l.join(' and ')}` : 'none'; };
  const egp = (x: number) => `${Math.round(x).toLocaleString('en-US')} EGP`;
  return [
    mail && `Meetings today: ${at(0)}. Meetings tomorrow: ${at(1)}. Meetings in the next 7 days: ${meet.length}. Answers from leads since yesterday: ${n.replies}. Drafts that wait for approval: ${n.drafts}`,
    leads && `Leads: ${n.leads}, new in the last 7 days: ${n.fresh}. Follow-ups due: ${n.due}`,
    month && today && `Money today: ${egp(today.total)} in, ${egp(today.spent)} out. Money this month: ${egp(month.total)} in, ${egp(month.spent)} out, net profit ${egp(month.profit)}. Open deals: ${n.deals}`,
  ].filter(Boolean).join('. ') + '.';
}
