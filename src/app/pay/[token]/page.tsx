import { notFound } from 'next/navigation';
import { sql } from '@/lib/db';
import { sortForClient } from '@/lib/payments';
import { getSettings } from '@/lib/settings';
import { LogoMark } from '@/components/logo';
import { PayForm } from '@/components/work-ui';
import { money } from '@/lib/util';

export const metadata = { title: 'Payment', robots: { index: false, follow: false }, referrer: 'no-referrer' as const };
export const dynamic = 'force-dynamic';

/** Public page behind a private link. Shows one request only: no client list, no other amounts. */
export default async function Pay({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [r] = await sql`select title, amount, currency, status from payment_requests where token = ${token}`;
  if (!r || r.status === 'cancelled') notFound();
  const { methods } = (await getSettings()).payments;
  const open = sortForClient(methods.filter((m) => m.enabled), r.currency);
  return (
    <main className="mx-auto w-full max-w-md px-4 py-12">
      <div className="mb-6 flex items-center gap-3"><LogoMark size={44} /><div><div className="font-medium">Seif Mohamed</div><div className="text-xs text-white/60">Web design and development</div></div></div>
      <div className="card p-6">
        <div dir="auto" className="text-sm text-white/65">{r.title}</div>
        <div className="mb-6 mt-1 text-3xl font-semibold tabular-nums">{money(r.amount, r.currency)}</div>
        {r.status === 'paid' ? <p className="text-sm text-emerald-300">Paid. Thank you.</p>
          : r.status === 'submitted' ? <p className="text-sm text-white/75">Thank you. Seif will check that the payment arrived and confirm it with you.</p>
          : open.length ? <PayForm token={token} methods={open} /> : <p className="text-sm text-white/75">Payment details are not ready yet. Please contact Seif.</p>}
      </div>
    </main>
  );
}
