// What Seifo says when you wake it up: everything new since last time, then what needs you today. Read from the database, so it works without an AI key.
import { sql } from './db';
import { TZ } from './util';

export type Lang = 'ar-EG' | 'en-US';
type Facts = {
  asking: string[]; leads: number; leadNames: string[]; clients: string[]; replies: string[]; done: string[]; failed: string[]; paid: string[]; arrived: string[];
  meetings: { title: string; at: string }[]; due: number; drafts: number; running: number;
};

export async function facts(since: Date): Promise<Facts> {
  const [r] = await sql`select
    (select coalesce(json_agg(coalesce(nullif(name, ''), email)), '[]') from users where status = 'pending') asking,
    (select count(*)::int from companies where created_at > ${since} and not is_client) leads,
    (select coalesce(json_agg(name), '[]') from (select name from companies where created_at > ${since} and not is_client order by score desc limit 3) x) lead_names,
    (select coalesce(json_agg(body), '[]') from (select body from notifications where kind = 'client' and created_at > ${since} and body is not null order by created_at desc limit 3) x) clients,
    (select coalesce(json_agg(distinct c.name), '[]') from messages m join companies c on c.id = m.company_id where m.direction = 'in' and m.created_at > ${since}) replies,
    (select coalesce(json_agg(title), '[]') from (select title from notifications where kind = 'agent' and created_at > ${since} and title not like '%failed%' order by created_at desc limit 4) x) done,
    (select coalesce(json_agg(title), '[]') from (select title from notifications where kind = 'agent' and created_at > ${since} and title like '%failed%' order by created_at desc limit 3) x) failed,
    (select coalesce(json_agg(coalesce(c.name, p.title)), '[]') from payment_requests p left join companies c on c.id = p.company_id where p.status = 'submitted') paid,
    (select coalesce(json_agg(t), '[]') from (select trim_scale(sum(amount)) || ' ' || currency t from money_in where status = 'new' and created_at > ${since} and arrived_at > ${since} group by currency) x) arrived,
    (select coalesce(json_agg(json_build_object('title', title, 'at', to_char(starts_at at time zone ${TZ}, 'HH24:MI')) order by starts_at), '[]') from meetings
      where not cancelled and starts_at > now() - interval '15 minutes' and (starts_at at time zone ${TZ})::date = (now() at time zone ${TZ})::date) meetings,
    (select count(*)::int from followups where done_at is null and due_at < now() + interval '12 hours') due,
    (select count(*)::int from messages where status = 'draft' and direction = 'out') drafts,
    (select (select count(*) from agent_runs where status = 'running' and started_at > now() - interval '1 day')::int + (select count(*) from builds where status = 'running')::int) running`;
  return { ...r, leadNames: r.lead_names } as unknown as Facts;
}

const and = (l: string[], word: string) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(word === 'و' ? '، ' : ', ')} ${word === 'و' ? 'و' : 'and '}${l.at(-1)}`);

export function tell(f: Facts, name: string, lang: Lang, hour: number): string {
  const ar = lang === 'ar-EG', first = name.split(/\s+/)[0], j = (l: string[]) => and(l.slice(0, 3), ar ? 'و' : 'and');
  const say: string[] = [];
  const add = (on: unknown, a: string, e: string) => { if (on) say.push(ar ? a : e); };
  add(f.asking.length, `في ${f.asking.length === 1 ? 'حد طالب' : `${f.asking.length} طالبين`} access: ${j(f.asking)}.`, `${j(f.asking)} ${f.asking.length === 1 ? 'is' : 'are'} asking for access.`);
  add(f.leads, `جالك ${f.leads} ليد جديد، أقواهم ${j(f.leadNames)}.`, `${f.leads} new ${f.leads === 1 ? 'lead' : 'leads'}. The strongest: ${j(f.leadNames)}.`);
  add(f.clients.length, `عميل جديد: ${j(f.clients)}.`, `New ${f.clients.length === 1 ? 'client' : 'clients'}: ${j(f.clients)}.`);
  add(f.replies.length, `رد عليك ${j(f.replies)}.`, `${j(f.replies)} replied to you.`);
  add(f.paid.length, `${j(f.paid)} بيقول إنه دفع، راجع الفلوس وأكد.`, `${j(f.paid)} says the payment is sent. Check it and confirm.`);
  add(f.arrived.length, `وصلك فلوس: ${j(f.arrived)}. أكدها من صفحة الفلوس.`, `Money arrived: ${j(f.arrived)}. Confirm it in Finances.`);
  add(f.done.length, `الـ agents خلصوا: ${j(f.done)}.`, `Your agents finished: ${j(f.done)}.`);
  add(f.failed.length, `وفي شغل وقف: ${j(f.failed)}.`, `Something stopped: ${j(f.failed)}.`);
  const fresh = say.length;
  add(f.meetings.length, `النهارده عندك ${j(f.meetings.map((m) => `${m.title} الساعة ${m.at}`))}.`, `Today you have ${j(f.meetings.map((m) => `${m.title} at ${m.at}`))}.`);
  add(f.due, `عندك ${f.due} متابعة مستنياك.`, `${f.due} ${f.due === 1 ? 'follow-up is' : 'follow-ups are'} due.`);
  add(f.drafts, `و${f.drafts} رسالة مستنية موافقتك.`, `${f.drafts} ${f.drafts === 1 ? 'draft is' : 'drafts are'} waiting for your approval.`);
  add(f.running, `ولسه في ${f.running} شغل ماشي دلوقتي.`, `${f.running} ${f.running === 1 ? 'job is' : 'jobs are'} still running.`);
  const hello = ar ? `${hour < 12 ? 'صباح الخير' : 'مساء الخير'} يا ${first}.` : `Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}, ${first}.`;
  if (!fresh) say.unshift(ar ? 'مفيش جديد من آخر مرة.' : 'Nothing new since last time.');
  return `${hello} ${say.join(' ')} ${ar ? 'تحب أعمل إيه؟' : 'What should I do?'}`;
}

/** `since` is the last time the news was read on this device. Never more than a week back. */
export async function news(name: string, lang: Lang, since?: Date | null) {
  const now = Date.now(), from = new Date(Math.max(now - 7 * 864e5, Math.min(now, since?.getTime() || now - 864e5)));
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: TZ }).format(now));
  return { text: tell(await facts(from), name, lang, hour), at: new Date(now).toISOString() };
}
