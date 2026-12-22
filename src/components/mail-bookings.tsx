import { ActionButton } from './action';
import { Card, CardHead } from './ui';
import { addBookingAction, putAwayAction } from '@/actions/work';

/** Bookings Seifo found in the owner's Gmail. */
export function MailBookings({ list }: { list: { id: string; from: string; summary: string; event: string }[] }) {
  if (!list.length) return null;
  return (
    <Card className="mb-4"><CardHead title="Bookings from your email" sub="Seifo found them in your Gmail" />
      <ul className="divide-y divide-line">{list.map((b) => (
        <li key={b.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5"><div className="min-w-0 flex-1"><p dir="auto" className="text-sm">{b.summary}</p><p className="mt-0.5 truncate text-xs text-white/60"><span className="tabular-nums">{b.event}</span> · {b.from}</p></div>
          <a className="btn-ghost btn-sm" href={`https://mail.google.com/mail/u/0/#inbox/${b.id}`} target="_blank" rel="noreferrer">Open email</a><ActionButton className="btn-ghost btn-sm" run={putAwayAction.bind(null, b.id)}>Ignore</ActionButton><ActionButton className="btn-primary btn-sm" run={addBookingAction.bind(null, b.id)}>Add to calendar</ActionButton></li>))}</ul></Card>
  );
}
