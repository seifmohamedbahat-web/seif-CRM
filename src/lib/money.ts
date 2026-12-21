import { sql } from './db';
import { getSettings } from './settings';
import { inBase, statements, type Line } from './profit';
import { TZ } from './util';

export const PERIOD = /^(all|\d{4}|\d{4}-(0[1-9]|1[0-2]))$/;
export const thisMonth = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ }).slice(0, 7);

/** Profit for a month (2026-12), a year (2026) or all time. Months follow Cairo time. */
export async function profit(period = thisMonth()) {
  if (!PERIOD.test(period)) throw new Error('Use a month like 2026-12, a year like 2026, or all');
  const like = period === 'all' ? '%' : `${period}%`;
  const [pays, exps, s] = await Promise.all([
    sql`select currency, sum(amount)::float amount from payments where to_char(paid_at at time zone ${TZ}, 'YYYY-MM') like ${like} group by 1`,
    sql`select currency, direct, sum(amount)::float amount from expenses where to_char(spent_at at time zone ${TZ}, 'YYYY-MM') like ${like} group by 1, 2`,
    getSettings(),
  ]);
  const each = statements(pays as unknown as Line[], exps as unknown as Line[]);
  return { period, each, total: each.length > 1 ? inBase(each, 'EGP', s.finance.rates) : each[0] ?? null, rates: s.finance.rates };
}
