'use client';
import { useEffect, useState } from 'react';

const fmt = (d: Date) => ({
  day: d.toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
  time: d.toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' }),
});
/** The date and the time in Cairo, on every page. */
export function Clock() {
  const [now, setNow] = useState<ReturnType<typeof fmt> | null>(null);
  useEffect(() => { const tick = () => setNow(fmt(new Date())); tick(); const t = setInterval(tick, 15_000); return () => clearInterval(t); }, []);
  return <time aria-label="Date and time in Cairo" className="hidden min-w-[9.5rem] flex-col text-xs leading-tight text-white/65 sm:flex">{now ? <><span className="tabular-nums text-sm font-medium text-white/90">{now.time}</span><span>{now.day}</span></> : <span>&nbsp;</span>}</time>;
}
