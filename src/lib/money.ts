import { look, sql } from './db';
import { rates } from './fx';
import { income } from './income';
import { inBase, statements, type Line } from './profit';
import { within } from './period';
import { TZ } from './util';

export const PERIOD = /^(all|\d{4}|\d{4}-(0[1-9]|1[0-2]))$/;
export const thisMonth = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ }).slice(0, 7);

/** Profit between two Cairo days. `total` joins the currencies in pounds, and is null while a rate is missing. */
export async function profitIn(r: { from: string | null; to: string | null }) {
  const [pays, exps, fx] = await Promise.all([
    look`select currency, sum(amount)::float amount from ${income()} i where ${within('i.at', r)} group by 1`,
    look`select currency, direct, sum(amount)::float amount from expenses where ${within('spent_at', r)} group by 1, 2`,
    rates(),
  ]);
  const each = statements(pays as unknown as Line[], exps as unknown as Line[]);
  return { each, total: each.length > 1 ? inBase(each, 'EGP', fx.rates) : each[0] ?? null, ...fx };
}
/** Profit for a month (2026-12), a year (2026) or all time. */
export async function profit(period = thisMonth()) {
  if (!PERIOD.test(period)) throw new Error('Use a month like 2026-12, a year like 2026, or all');
  const [y, m] = period.split('-');
  return { period, ...(await profitIn(period === 'all' ? { from: null, to: null } : { from: `${y}-${m ?? '01'}-01`, to: new Date(Date.UTC(Number(y), Number(m ?? 12), 0, 12)).toISOString().slice(0, 10) })) };
}
