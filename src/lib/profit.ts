// Gross and net profit from what was really paid in and out.
//   Money in − project costs = gross profit.   Gross profit − running costs = net profit.
export type Line = { currency: string; amount: number; direct?: boolean };
export type Statement = { currency: string; revenue: number; direct: number; gross: number; running: number; net: number; grossMargin: number | null; netMargin: number | null };

/** What an expense can be. You can also write your own. `direct` = normally paid to deliver a client's project. */
export const CATEGORIES: { name: string; direct: boolean }[] = [
  { name: 'Freelancers', direct: true }, { name: 'Themes and apps for a client', direct: true }, { name: 'Domains and hosting', direct: false },
  { name: 'Software and subscriptions', direct: false }, { name: 'Ads', direct: false }, { name: 'Equipment', direct: false }, { name: 'Internet and phone', direct: false },
  { name: 'Transport', direct: false }, { name: 'Transfer fees', direct: false }, { name: 'Taxes', direct: false }, { name: 'Other', direct: false },
];
const OLD: Record<string, string> = { tools: 'Software and subscriptions', domains: 'Domains and hosting', ads: 'Ads', people: 'Freelancers', other: 'Other' };
export const categoryLabel = (c: string) => OLD[c] ?? c;
/** The usual spelling when the category is a known one, otherwise exactly what was written. */
export const cleanCategory = (c: string | null) => { const t = (c ?? '').trim().replace(/\s+/g, ' ').slice(0, 60); return CATEGORIES.find((x) => x.name.toLowerCase() === t.toLowerCase())?.name ?? (t || 'Other'); };

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** One statement per currency. Different currencies are only joined by `inBase`, with rates the owner typed. */
export function statements(revenue: Line[], expenses: Line[]): Statement[] {
  const m = new Map<string, { revenue: number; direct: number; running: number }>();
  const at = (c: string) => { let x = m.get(c); if (!x) m.set(c, (x = { revenue: 0, direct: 0, running: 0 })); return x; };
  for (const p of revenue) at(p.currency).revenue += p.amount;
  for (const e of expenses) at(e.currency)[e.direct ? 'direct' : 'running'] += e.amount;
  return [...m].map(([currency, x]) => {
    const gross = x.revenue - x.direct, net = gross - x.running;
    return { currency, revenue: r2(x.revenue), direct: r2(x.direct), gross: r2(gross), running: r2(x.running), net: r2(net), grossMargin: pct(gross, x.revenue), netMargin: pct(net, x.revenue) };
  }).sort((a, b) => Number(b.currency === 'EGP') - Number(a.currency === 'EGP') || b.revenue - a.revenue);
}

/** Everything in one currency, or null while a rate is missing. rates.USD = how much one dollar is worth in the base currency. */
export function inBase(list: Statement[], base: string, rates: Record<string, number>): Statement | null {
  if (list.some((s) => s.currency !== base && !(rates[s.currency] > 0))) return null;
  const f = (s: Statement) => (s.currency === base ? 1 : rates[s.currency]);
  return statements(list.map((s) => ({ currency: base, amount: s.revenue * f(s) })), list.flatMap((s) => [{ currency: base, amount: s.direct * f(s), direct: true }, { currency: base, amount: s.running * f(s) }]))[0] ?? null;
}
