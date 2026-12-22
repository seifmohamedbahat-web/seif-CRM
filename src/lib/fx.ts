// What other currencies are worth in Egyptian pounds. A rate you typed always wins. The others come from a free public list (no key), once a day.
import { look, sql } from './db';
import { getSettings } from './settings';
import { jfetch } from './integrations/http';

const LISTS = ['https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/egp.min.json', 'https://latest.currency-api.pages.dev/v1/currencies/egp.min.json'];
const WANTED = ['USD', 'EUR', 'GBP', 'SAR', 'AED', 'KWD', 'QAR', 'USDT', 'USDC', 'BTC'];
const DAY = 864e5;
type Saved = { at: string; date: string; rates: Record<string, number> };
let failedAt = 0;

async function fresh(): Promise<Saved | null> {
  for (const url of LISTS) try {
    const j = await jfetch<{ date?: string; egp?: Record<string, number> }>(url, { timeoutMs: 4000 }), rates: Record<string, number> = {};
    for (const c of WANTED) { const n = Number(j.egp?.[c.toLowerCase()]); if (n > 0) rates[c] = Math.round((1 / n) * 1e4) / 1e4; }
    if (!rates.USD || !j.date) continue;
    failedAt = 0;
    const v: Saved = { at: new Date().toISOString(), date: j.date, rates };
    await sql`insert into settings (key, value) values ('fx', ${sql.json(v)}) on conflict (key) do update set value = excluded.value, updated_at = now()`;
    return v;
  } catch { /* the next list */ }
  failedAt = Date.now();
  return null;
}

/** `force` = the Refresh button. `own` = the currencies whose rate you typed. `date` = the day of the free list. */
export async function rates(force = false): Promise<{ rates: Record<string, number>; date: string | null; own: string[] }> {
  const [[row], { finance }] = await Promise.all([look`select value from settings where key = 'fx'`, getSettings()]);
  let list = row?.value as Saved | undefined;
  if (force || ((!list || Date.now() - Date.parse(list.at) > DAY) && Date.now() - failedAt > DAY / 48)) list = (await fresh()) ?? list;
  const own = Object.fromEntries(Object.entries(finance.rates).filter(([, n]) => n > 0));
  return { rates: { ...list?.rates, ...own }, date: list?.date ?? null, own: Object.keys(own) };
}
/** Null while the rate is not known. */
export const inPounds = (amount: number, currency: string, r: Record<string, number>) => (currency === 'EGP' ? amount : r[currency] > 0 ? amount * r[currency] : null);
