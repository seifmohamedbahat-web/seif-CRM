// The dates of every page with numbers. Days are Cairo days ("2026-12-22"), and both ends are included.
import { TZ } from './util';

export const RANGES = {
  today: 'Today', yesterday: 'Yesterday', 7: 'Last 7 days', 14: 'Last 14 days', 30: 'Last 30 days', 90: 'Last 90 days', 365: 'Last 365 days',
  month: 'This month', 'last-month': 'Last month', year: 'This year', 'last-year': 'Last year', all: 'All time',
  tomorrow: 'Tomorrow', next7: 'Next 7 days', next30: 'Next 30 days',
} as const;
export type RangeKey = keyof typeof RANGES;
export type Range = {
  key: string; label: string; from: string | null; to: string | null;
  /** The days before it, to compare with. */ prev: { from: string; to: string } | null;
  /** Only days that are still to come. */ ahead: boolean;
  /** One point in a chart. */ step: 'day' | 'week' | 'month';
};
export type RangeQuery = { range?: string | string[]; from?: string | string[]; to?: string | string[] };

const DAY = 864e5;
const ms = (d: string) => Date.parse(`${d}T12:00:00Z`); // noon, so that no clock change moves the day
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const add = (d: string, n: number) => iso(ms(d) + n * DAY);
const days = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY) + 1;
const lastDay = (y: number, m: number) => iso(Date.UTC(y, m, 0, 12)); // m = 1…12
const pad = (n: number) => String(n).padStart(2, '0');
const real = (d: unknown): d is string => typeof d === 'string' && /^20\d\d-\d\d-\d\d$/.test(d) && !Number.isNaN(ms(d)) && iso(ms(d)) === d;
export const cairoToday = (now = new Date()) => now.toLocaleDateString('sv-SE', { timeZone: TZ });
export const nice = (d: string, year = true) => new Date(ms(d)).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });

/** What the address of the page asks for. Anything it does not understand gives `fallback`. */
export function rangeOf(q: RangeQuery, fallback: RangeKey | `${number}` = 30, now = new Date()): Range {
  const t = cairoToday(now), [y, m, d] = t.split('-').map(Number);
  const make = (key: string, label: string, from: string, to: string, prev: Range['prev'] | undefined = undefined): Range => {
    const n = days(from, to), ahead = from > t;
    return { key, label, from, to, ahead, prev: prev !== undefined ? prev : ahead ? null : { from: add(from, -n), to: add(from, -1) }, step: n <= 45 ? 'day' : n <= 200 ? 'week' : 'month' };
  };
  if (real(q.from) || real(q.to)) {
    const a = real(q.from) ? q.from : (q.to as string), b = real(q.to) ? q.to : a > t ? a : t, [from, to] = a <= b ? [a, b] : [b, a];
    if ((q.from === undefined || real(q.from)) && (q.to === undefined || real(q.to))) return make('custom', from === to ? nice(from) : `${nice(from)} to ${nice(to)}`, from, to);
  }
  const key = (typeof q.range === 'string' && Object.hasOwn(RANGES, q.range) ? q.range : String(fallback)) as `${RangeKey}`;
  const label = RANGES[key as RangeKey], month = (yy: number, mm: number) => [`${yy}-${pad(mm)}-01`, lastDay(yy, mm)] as const;
  const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1];
  switch (key) {
    case 'today': return make(key, label, t, t);
    case 'yesterday': return make(key, label, add(t, -1), add(t, -1));
    case 'tomorrow': return make(key, label, add(t, 1), add(t, 1));
    case 'next7': return make(key, label, add(t, 1), add(t, 7));
    case 'next30': return make(key, label, add(t, 1), add(t, 30));
    case 'month': { const [a, b] = month(y, m), [pa, pb] = month(py, pm), same = `${py}-${pad(pm)}-${pad(d)}`; return make(key, label, a, b, { from: pa, to: same < pb ? same : pb }); }
    case 'last-month': { const [a, b] = month(py, pm); const [qy, qm] = pm === 1 ? [py - 1, 12] : [py, pm - 1], [qa, qb] = month(qy, qm); return make(key, label, a, b, { from: qa, to: qb }); }
    case 'year': { const same = `${y - 1}-${pad(m)}-${pad(d)}`, end = lastDay(y - 1, m); return make(key, label, `${y}-01-01`, `${y}-12-31`, { from: `${y - 1}-01-01`, to: same < end ? same : end }); }
    case 'last-year': return make(key, label, `${y - 1}-01-01`, `${y - 1}-12-31`, { from: `${y - 2}-01-01`, to: `${y - 2}-12-31` });
    case 'all': return { key, label, from: null, to: null, prev: null, ahead: false, step: 'month' };
    default: return make(key, label, add(t, 1 - Number(key)), t);
  }
}

/** The start of the day, week (Monday) or month a date is in, the way the database cuts them. */
const startOf = (d: string, step: Range['step']) => (step === 'month' ? `${d.slice(0, 7)}-01` : step === 'week' ? add(d, -((new Date(ms(d)).getUTCDay() + 6) % 7)) : d);
/** Every point of a chart, also the ones where nothing happened. `first` = the oldest day with data, for "all time". */
export function buckets(r: Pick<Range, 'from' | 'to' | 'step'>, first?: string | null, now = new Date()): { key: string; label: string }[] {
  const t = cairoToday(now), from = r.from ?? first, to = r.to && r.to < t ? r.to : r.from && r.from > t ? r.to! : t, out: { key: string; label: string }[] = [];
  if (!from) return out;
  for (let k = startOf(from, r.step); k <= to && out.length < 400; k = r.step === 'day' ? add(k, 1) : r.step === 'week' ? add(k, 7) : startOf(add(k, 32), 'month'))
    out.push({ key: k, label: r.step === 'month' ? new Date(ms(k)).toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'short', year: '2-digit' }) : nice(k, false) });
  return out;
}

/** Percent more or less than before. Null when there was nothing before. */
export const change = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);
