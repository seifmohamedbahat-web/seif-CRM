// Where money comes from, in one place: the payments you recorded, and what impact.com and Shopify Partner report by themselves.
import { sql } from './db';
import { has } from './env';
import { markClient } from './clients';
import * as impact from './integrations/impact';
import { isMoneyFrom, isWebsite, MONEY_FROM, type MoneyFrom } from './payments';
import { transactions } from './integrations/shopify';
import { within } from './period';
import type { Range } from './range';
import { plainError } from './util';

export { isMoneyFrom, MONEY_FROM, type MoneyFrom } from './payments';

/** All money in. A payout of commissions is the same money as the commissions, so once a service reports its own earnings, its payouts are left out. */
export const income = () => sql`(
  select p.id::text id, p.source, p.amount, p.currency, p.paid_at at, p.company_id, p.method, p.note label from payments p
    where p.paid_at < coalesce((select min(e.at) from earnings e where e.source = p.source and e.state = 'approved'), 'infinity'::timestamptz)
  union all select external_id, source, amount, currency, at, null::uuid, null::text, label from earnings where state = 'approved')`;

export type SourceRow = { source: MoneyFrom; currency: string; total: number; count: number };
/** Money in per source and currency, and the commissions that are not approved yet. */
export async function bySource(r: Pick<Range, 'from' | 'to'>): Promise<{ rows: SourceRow[]; pending: SourceRow[] }> {
  const [rows, pending] = await Promise.all([
    sql`select source, currency, sum(amount)::float total, count(*)::int count from ${income()} i where ${within('i.at', r)} group by 1, 2 order by 3 desc`,
    sql`select source, currency, sum(amount)::float total, count(*)::int count from earnings where state = 'pending' group by 1, 2`,
  ]);
  return { rows: rows as unknown as SourceRow[], pending: pending as unknown as SourceRow[] };
}

export type NewPayment = { companyId?: string | null; projectId?: string | null; meetingId?: string | null; /** 'website' or nothing = a website, and its deal says which kind. */ source?: MoneyFrom | 'website'; kind: 'deposit' | 'balance' | 'other'; amount: number; currency: string; method?: string | null; note?: string | null; by: string; at?: Date };
const EARLY = ['new', 'researched', 'demo_ready', 'contacted', 'followup_1', 'followup_2', 'replied', 'meeting_booked', 'meeting_confirmed'];

/** Saves one payment and everything that follows from it: the deal it belongs to, and how far the lead is. */
export async function recordPayment(p: NewPayment): Promise<string> {
  const asked = p.source ?? 'website', company = p.companyId ?? null, site = asked === 'website' || isWebsite(asked);
  if (!site && !isMoneyFrom(asked)) throw new Error(`Unknown source of money. Use one of: ${Object.keys(MONEY_FROM).join(', ')}`);
  if (!(p.amount > 0) || p.amount > 1e9) throw new Error('Enter an amount');
  if (!['deposit', 'balance', 'other'].includes(p.kind)) throw new Error('Unknown kind of payment');
  let deal = p.projectId ?? null, source = (asked === 'website' ? 'website_custom' : asked) as MoneyFrom;
  if (site) {
    // A kind chosen on purpose is only for a deal of that kind. Between two deals the owner chooses.
    const open = deal || !company ? [] : await sql`select id from client_projects where company_id = ${company} and status not in ('lost', 'handed_over') and (${asked} = 'website' or 'website_' || kind = ${asked}) limit 2`;
    if (open.length === 1) deal = open[0].id;
    const [is] = deal ? await sql`select kind from client_projects where id = ${deal}` : asked === 'website' && company ? await sql`select kind from client_projects where company_id = ${company} order by created_at desc limit 1` : [];
    if (is) source = `website_${is.kind as 'shopify' | 'custom'}`;
  }
  const [r] = await sql`insert into payments (company_id, project_id, meeting_id, source, kind, amount, currency, method, note, logged_by, paid_at)
    values (${company}, ${deal}, ${p.meetingId ?? null}, ${source}, ${p.kind}, ${p.amount}, ${p.currency}, ${p.method ?? null}, ${p.note ?? null}, ${p.by}, ${p.at ?? new Date()}) returning id`;
  if (deal) await sql`update client_projects set status = 'in_progress' where id = ${deal} and status = 'offer'`; // paid, so the offer was accepted
  if (company && site) {
    if (p.kind === 'deposit') await sql`update companies set status = 'deposit_paid', updated_at = now() where id = ${company} and status = any(${EARLY})`;
    if (p.kind === 'balance') await sql`update companies set status = 'paid_full', updated_at = now() where id = ${company}`;
    await markClient(company);
  }
  return r.id as string;
}

// ───── What the services report ─────
type Earning = { external_id: string; source: MoneyFrom; amount: number; currency: string; state: string; kind: string | null; label: string | null; at: Date };
const HOUR = 3_600_000;
let readAt = 0;

/** Reads commissions (impact.com) and Shopify Partner earnings. At most once an hour unless asked by hand. */
export async function syncEarnings(force = false): Promise<{ saved: number; problems: string[] }> {
  const out = { saved: 0, problems: [] as string[] };
  if (!force && Date.now() - readAt < HOUR) return out;
  readAt = Date.now();
  const known = new Map((await sql`select source, max(at) last from earnings group by 1`).map((r) => [r.source as string, r.last as Date]));
  const jobs: [MoneyFrom, boolean, () => Promise<Earning[]>][] = [
    // A commission can still change for months, so half a year is read again every time.
    ['shopify_affiliate', has('IMPACT_ACCOUNT_SID', 'IMPACT_AUTH_TOKEN'), async () => (await impact.commissions(known.has('shopify_affiliate') ? 180 : 730)).map((a) => ({ external_id: `impact:${a.id}`, source: 'shopify_affiliate', amount: a.amount, currency: a.currency, state: ['approved', 'reversed'].includes(a.state) ? a.state : 'pending', kind: a.kind, label: a.program, at: new Date(a.at) }))],
    ['shopify_partner', has('SHOPIFY_PARTNER_ID', 'SHOPIFY_PARTNER_TOKEN'), async () => (await transactions({ all: true, since: known.has('shopify_partner') ? new Date(known.get('shopify_partner')!.getTime() - 60 * 24 * HOUR) : undefined })).flatMap((t) => (t.money ? [{ external_id: `shopify:${t.id}`, source: 'shopify_partner' as const, amount: Number(t.money.amount) || 0, currency: t.money.currencyCode, state: 'approved', kind: t.kind, label: t.shop, at: new Date(t.at) }] : []))],
  ];
  await Promise.all(jobs.map(async ([source, on, read]) => {
    if (!on) return;
    try {
      const list = await read();
      for (let i = 0; i < list.length; i += 500) await sql`insert into earnings ${sql(list.slice(i, i + 500))} on conflict (external_id) do update set amount = excluded.amount, currency = excluded.currency, state = excluded.state, kind = excluded.kind, label = excluded.label, at = excluded.at, updated_at = now()`;
      out.saved += list.length;
    } catch (e) { out.problems.push(`${MONEY_FROM[source]}: ${plainError(e)}`); }
  }));
  return out;
}
