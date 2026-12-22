// When Seifo rings on this device, on the clock in Cairo. Every device rings once for each call. Shared by the CRM and the small bar on the desktop.
export type RingKind = 'daily' | 'weekly' | 'monthly';
export type Rings = Record<RingKind, string | null>;
export const isRing = (k: unknown): k is RingKind => k === 'daily' || k === 'weekly' || k === 'monthly';
type Clock = { day: string; min: number; thursday: boolean };
export function cairoClock(now = new Date()): Clock {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(now), g = (t: string) => p.find((x) => x.type === t)!.value;
  return { day: `${g('year')}-${g('month')}-${g('day')}`, min: Number(g('hour')) * 60 + Number(g('minute')), thursday: g('weekday').startsWith('Thu') };
}
/** The call that is due now and did not ring yet. `rang` says on which day each one rang last. */
export function ringDue(r: Rings, c: Clock, rang: (k: RingKind) => string | null): RingKind | null {
  for (const k of ['monthly', 'weekly', 'daily'] as const) {
    const at = r[k]; if (!at || (k === 'weekly' && !c.thursday) || (k === 'monthly' && !c.day.endsWith('-01'))) continue;
    const [h, m] = at.split(':').map(Number), due = h * 60 + m; if (c.min >= due && c.min < due + 120 && rang(k) !== c.day) return k;
  }
  return null;
}
const KEY = (k: RingKind) => `seifo.called.${k}`;
export const rangOn = (k: RingKind) => { try { return localStorage.getItem(KEY(k)); } catch { return cairoClock().day; } }; // without storage it would ring again and again, so it does not ring at all
export const markRang = (k: RingKind) => { try { localStorage.setItem(KEY(k), cairoClock().day); } catch { /* storage may be blocked */ } };
