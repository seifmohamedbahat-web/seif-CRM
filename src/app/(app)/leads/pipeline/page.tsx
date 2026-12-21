import Link from 'next/link';
import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { PageHeader, STATUS_LABEL, STATUS_TONE } from '@/components/ui';
import { cn } from '@/lib/util';

export const metadata = { title: 'Pipeline' };
const COLS = ['researched', 'demo_ready', 'contacted', 'followup_1', 'followup_2', 'replied', 'meeting_booked', 'meeting_confirmed', 'deposit_paid', 'in_progress', 'delivered', 'paid_full'];
const DOT: Record<string, string> = { gray: 'bg-white/30', cyan: 'bg-cyan-400', blue: 'bg-blue-400', violet: 'bg-violet-400', amber: 'bg-amber-400', green: 'bg-emerald-400', red: 'bg-red-400' };

export default async function Pipeline() {
  const u = await pageAccess('leads', 'view');
  if (u.role === 'client_builder') return null;
  const rows = await sql`select id, name, industry, city, status, score from companies where status = any(${COLS}) order by score desc, updated_at desc limit 400`;
  const by = Object.groupBy(rows, (r) => r.status);
  return (
    <>
      <PageHeader eyebrow="Sales" title="Pipeline" accent="board." sub="Every stage from fresh lead to paid. Open a lead to move it." />
      <div className="-mx-4 overflow-x-auto px-4 pb-4 sm:-mx-8 sm:px-8">
        <div className="flex gap-3" style={{ minWidth: COLS.length * 252 }}>
          {COLS.map((c) => {
            const items = by[c] ?? [];
            return (
              <section key={c} className="w-[240px] shrink-0">
                <div className="mb-2.5 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-white/55"><span className={cn('h-1.5 w-1.5 rounded-full', DOT[STATUS_TONE[c] ?? 'gray'])} />{STATUS_LABEL(c)}</div>
                  <span className="font-mono text-[11px] text-white/35">{items.length}</span>
                </div>
                <div className="space-y-2 rounded-2xl border border-white/[0.06] bg-white/[0.015] p-2">
                  {items.slice(0, 25).map((l) => (
                    <Link key={l.id} href={`/leads/${l.id}`} className="block rounded-xl border border-white/[0.08] bg-[#0b0b0c] p-3 transition hover:border-blue-500/40">
                      <div className="truncate text-[13px] font-semibold">{l.name}</div>
                      <div className="mt-1 truncate text-[11px] text-white/40">{[l.industry, l.city].filter(Boolean).join(' · ') || '—'}</div>
                    </Link>
                  ))}
                  {items.length > 25 && <div className="px-2 py-1 text-center text-[11px] text-white/30">+{items.length - 25} more</div>}
                  {items.length === 0 && <div className="px-2 py-6 text-center text-[11px] text-white/20">empty</div>}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}
