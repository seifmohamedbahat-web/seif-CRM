// What each connector has cost so far: what you wrote down, what renewed by itself, and what the calls of Bland used up.
import { look, sql } from './db';
import { saveSubscription } from './costs';
import { CURRENCIES } from './deal-status';
import { cairoToday } from './range';
import { TZ } from './util';

/** `used`: taken from credit that was paid before, so it is not counted as a payment again. */
export type ConnectorPayment = { id: string; at: Date; title: string; amount: number; currency: string; note: string | null; used: boolean };
const SOFTWARE = 'Software and subscriptions';

export async function payConnector(p: { id: string; name: string; amount: number; currency: string; date?: string | null; every?: 'once' | 'month' | 'year'; note?: string | null }, by: string) {
  const day = p.date || cairoToday(), every = p.every ?? 'once', currency = p.currency.toUpperCase();
  if (!(p.amount > 0 && p.amount < 1e9)) throw new Error('Enter an amount'); if (!CURRENCIES.includes(currency)) throw new Error('Unknown currency');
  if (!/^20\d\d-\d\d-\d\d$/.test(day) || !Date.parse(day)) throw new Error('Choose a date');
  let sub: string | null = null;
  if (every !== 'once') {
    const [y, m, d] = day.split('-').map(Number), ny = every === 'year' ? y + 1 : m === 12 ? y + 1 : y, nm = every === 'year' ? m : (m % 12) + 1, last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
    sub = await saveSubscription({ title: p.name, amount: p.amount, currency, every, next: `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`, note: p.note });
    await sql`update subscriptions set connector = ${p.id}, day = ${d} where id = ${sub}`;
  }
  await sql`insert into expenses (title, category, amount, currency, note, spent_at, logged_by, connector, subscription_id) values (${p.name}, ${SOFTWARE}, ${p.amount}, ${currency}, ${p.note?.trim() || null}, ${new Date(`${day}T12:00:00Z`)}, ${by}, ${p.id}, ${sub})`;
}
const word = (name: string) => name.replace(/\s*\(.*/, '').trim().toLowerCase();
/** By connector, newest first. An expense from before counts too, when it is software and starts with the name of the connector. */
export async function connectorHistory(list: { id: string; name: string }[]): Promise<Record<string, ConnectorPayment[]>> {
  const [paid, calls] = await Promise.all([
    look`select id::text, title, amount::float amount, currency, note, spent_at at, connector from expenses where connector is not null or category = ${SOFTWARE} order by spent_at desc limit 1000`,
    look`select to_char(starts_at at time zone ${TZ}, 'FMMonth YYYY') m, max(starts_at) at, sum(price)::float n from phone_calls where price > 0 group by 1 order by 2 desc limit 24`,
  ]), out: Record<string, ConnectorPayment[]> = {}, put = (id: string, p: ConnectorPayment) => (out[id] ??= []).push(p);
  for (const e of paid) { const id = e.connector ?? list.find((c) => e.title.toLowerCase().startsWith(word(c.name)))?.id; if (id) put(id, { id: e.id, at: e.at, title: e.title, amount: e.amount, currency: e.currency, note: e.note, used: false }); }
  for (const c of calls) put('bland', { id: `calls-${c.m}`, at: c.at, title: `Calls in ${c.m}`, amount: Math.round(c.n * 1000) / 1000, currency: 'USD', note: 'Taken from your Bland credit', used: true });
  return out;
}
