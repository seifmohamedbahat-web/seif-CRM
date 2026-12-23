// What each project cost and really earned, and the subscriptions that renew by themselves.
import { inPounds, rates } from './fx';
import { saveDeal } from './deals';
import { look, sql } from './db';
import { CURRENCIES } from './deal-status';
import { notify } from './notify';
import { within } from './period';
import type { SiteKind } from './payments';
import { money, TZ } from './util';

type Dates = { from: string | null; to: string | null };
export type ProjectProfit = { id: string; name: string; company: string | null; company_id: string | null; kind: SiteKind; status: string; /** Everything in pounds. */ price: number | null; paid: number; /** Costs in the chosen dates. */ cost: number; allCost: number; /** Price minus all costs: what stays when it is fully paid. */ final: number | null; /** What came in minus all costs. */ soFar: number };
/** Projects that are won, or already cost or brought something. `r` limits only the column `cost`. */
export async function projectProfits(r: Dates): Promise<ProjectProfit[]> {
  const [fx, deals, pays, costs] = await Promise.all([
    rates(),
    look`select p.id, p.name, p.kind, p.status, p.price::float price, p.currency, p.company_id, c.name company from client_projects p left join companies c on c.id = p.company_id
      where p.status not in ('offer', 'lost') or exists (select 1 from expenses where project_id = p.id) or exists (select 1 from payments where project_id = p.id) order by p.created_at desc limit 200`,
    look`select project_id id, currency, sum(amount)::float total from payments where project_id is not null group by 1, 2`,
    look`select project_id id, currency, sum(amount)::float total, coalesce(sum(amount) filter (where ${within('spent_at', r)}), 0)::float here from expenses where project_id is not null group by 1, 2`,
  ]);
  const egp = (rows: Iterable<Record<string, unknown>>, id: string, key = 'total') => { let n = 0; for (const x of rows) if (x.id === id) n += inPounds(Number(x[key]), String(x.currency), fx.rates) ?? 0; return Math.round(n); };
  return deals.map((d) => {
    const price = d.price === null ? null : inPounds(d.price, d.currency, fx.rates), paid = egp(pays, d.id), allCost = egp(costs, d.id);
    return { id: d.id, name: d.name, company: d.company, company_id: d.company_id, kind: d.kind, status: d.status, price: price === null ? null : Math.round(price), paid, cost: egp(costs, d.id, 'here'), allCost, final: price === null ? null : Math.round(price - allCost), soFar: paid - allCost };
  });
}
/** The project of an expense. 'new' writes the project down with the price it was closed at; a price for an existing one corrects it. */
export async function projectOf(o: { project?: string | null; name?: string | null; price?: number | null; currency?: string | null; kind?: SiteKind | null }): Promise<string | null> {
  if (!o.project) return null;
  if (o.project !== 'new') {
    const [d] = await sql`select price::float price, currency from client_projects where id = ${o.project}`;
    if (!d) throw new Error('This project does not exist any more');
    if (o.price != null && (o.price !== d.price || (o.currency && o.currency !== d.currency))) await saveDeal({ id: o.project, price: o.price, currency: o.currency });
    return o.project;
  }
  if (!o.name?.trim()) throw new Error('Write the name of the project');
  return saveDeal({ name: o.name, price: o.price, currency: o.currency, kind: o.kind, status: 'in_progress' });
}

// ───── Subscriptions ─────
export type Subscription = { id: string; title: string; amount: number; currency: string; every: 'month' | 'year'; next: string; note: string | null; active: boolean; days: number };
export const cairoToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ });
export async function saveSubscription(s: { id?: string | null; title: string; amount: number; currency?: string; every?: 'month' | 'year'; next: string; note?: string | null }): Promise<string> {
  const title = s.title?.trim().slice(0, 120), currency = (s.currency ?? 'EGP').toUpperCase(), every = s.every ?? 'month';
  if (!title) throw new Error('What is the subscription for?');
  if (!(s.amount > 0 && s.amount < 1e9)) throw new Error('Give an amount above zero');
  if (!CURRENCIES.includes(currency)) throw new Error(`Unknown currency. Use one of: ${CURRENCIES.join(', ')}`);
  if (every !== 'month' && every !== 'year') throw new Error('A subscription renews every month or every year');
  if (!/^20\d\d-\d\d-\d\d$/.test(s.next ?? '') || !Date.parse(s.next)) throw new Error('Choose the date it renews next');
  const row = { title, amount: s.amount, currency, every, next_on: s.next, day: Number(s.next.slice(8)), note: s.note?.trim() || null };
  const [r] = s.id ? await sql`update subscriptions set ${sql(row)}, reminded_for = case when next_on = ${s.next} then reminded_for end where id = ${s.id} returning id` : await sql`insert into subscriptions ${sql(row)} returning id`;
  if (!r) throw new Error('This subscription does not exist any more');
  return r.id;
}
export const subscriptions = async (today = cairoToday()) => (await look`select id, title, amount::float amount, currency, every, to_char(next_on, 'YYYY-MM-DD') next, note, active, (next_on - ${today}::date) days from subscriptions order by active desc, next_on`) as unknown as Subscription[];
export const renewsWithin = async (days: number, today = cairoToday()) => (await subscriptions(today)).filter((s) => s.active && s.days >= 0 && s.days <= days);
/** What all of them cost in a month, in pounds. */
export async function monthlyCost(): Promise<number> {
  const [l, fx] = await Promise.all([subscriptions(), rates()]);
  return Math.round(l.filter((s) => s.active).reduce((n, s) => n + (inPounds(s.amount, s.currency, fx.rates) ?? 0) / (s.every === 'year' ? 12 : 1), 0));
}
/** Writes down what renewed until today. Every step is one statement that only works for the date it saw, so two runs at once never count twice. */
export async function renewSubscriptions(today = cairoToday()): Promise<number> {
  let n = 0;
  for (let round = 0; round < 36; round++) {
    const done = await sql`with due as (update subscriptions s set next_on = (select least(m + (s.day - 1) * interval '1 day', m + interval '1 month - 1 day')::date from (select date_trunc('month', s.next_on::timestamp) + case s.every when 'year' then interval '1 year' else interval '1 month' end m) x)
        from (select id, next_on from subscriptions where active and next_on <= ${today}::date for update) old where s.id = old.id and s.next_on = old.next_on returning s.id, s.title, s.amount, s.currency, s.connector, old.next_on was)
      insert into expenses (title, category, amount, currency, direct, spent_at, logged_by, subscription_id, connector) select title, 'Software and subscriptions', amount, currency, false, (was + time '12:00') at time zone 'UTC', 'Subscription', id, connector from due returning id`;
    if (!done.length) break;
    n += done.length;
  }
  return n;
}
/** Seven days before, once for each renewal. */
export async function remindSubscriptions(today = cairoToday()): Promise<number> {
  const l = await sql`update subscriptions set reminded_for = next_on where active and next_on - ${today}::date between 0 and 7 and reminded_for is distinct from next_on returning title, amount::float amount, currency, every, next_on::text d, (next_on - ${today}::date) days`;
  for (const s of l) await notify({ kind: 'payment', title: `${s.title} renews on ${new Date(`${s.d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`, body: `${money(s.amount, s.currency)} every ${s.every}${s.days ? `, in ${s.days} ${s.days === 1 ? 'day' : 'days'}` : ', today'}. Cancel it before then if you do not need it any more.`, href: '/expenses#subscriptions' });
  return l.length;
}
