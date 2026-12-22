import { cn } from '@/lib/util';

export function PageHeader({ title, sub, actions }: { title: string; sub?: string; actions?: React.ReactNode }) {
  return (
    <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="w-fit border-b-[3px] border-brand pb-1.5 text-2xl font-semibold tracking-tight">{title}</h1>
        {sub && <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <section className={cn('card', className)}>{children}</section>;
}

export function CardHead({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-brand/60 px-5 py-4">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold">{title}</h2>
        {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

/** More or less than in the days before. Colour says whether that is good, the sign says which way. */
export function Delta({ now, before, good = 'up', than }: { now: number; before: number | null | undefined; good?: 'up' | 'down'; /** Which days it is compared with. */ than?: string }) {
  if (before == null || (!now && !before)) return null;
  const c = before > 0 ? Math.round(((now - before) / before) * 100) : null;
  return <span title={than ? `Compared with ${than}` : undefined} className={cn('whitespace-nowrap text-xs tabular-nums group-first:text-white', c === 0 ? 'text-white/60' : (c === null || c > 0) === (good === 'up') ? 'text-emerald-300' : 'text-red-300')}>{c === null ? 'New' : `${c > 0 ? '+' : ''}${c}%`}</span>;
}
export const Stats = ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={cn('grid grid-cols-2 gap-3 lg:grid-cols-4', className)}>{children}</div>;

/** One number. The first one in a row is the one that matters most, so it stands on blue. */
export function Stat({ label, value, hint, tone = 'default', delta }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'default' | 'good' | 'warn'; delta?: React.ReactNode }) {
  return (
    <div className="card group border-brand/50 p-5 first:border-brand first:bg-brand">
      <div className="text-sm text-brand-400 group-first:text-white">{label}</div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-2"><span className={cn('min-w-0 break-words text-xl font-semibold sm:text-2xl', tone === 'good' && 'text-emerald-300', tone === 'warn' && 'text-amber-300', 'group-first:text-white')}>{value}</span>{delta}</div>
      {hint && <div className="mt-1 text-xs text-muted group-first:text-white/90">{hint}</div>}
    </div>
  );
}

/** A state shown as plain coloured text. No badge shapes. */
const TONES = { blue: 'text-brand-400', green: 'text-emerald-300', amber: 'text-amber-300', red: 'text-red-300', gray: 'text-white/60' } as const;
export type Tone = keyof typeof TONES;
export function Tag({ tone = 'gray', children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return <span className={cn('whitespace-nowrap text-xs', TONES[tone], className)}>{children}</span>;
}

export const STATUS_TONE: Record<string, Tone> = {
  new: 'gray', researched: 'gray', demo_ready: 'blue', contacted: 'blue', followup_1: 'blue', followup_2: 'blue', replied: 'amber',
  meeting_booked: 'amber', meeting_confirmed: 'amber', deposit_paid: 'green', in_progress: 'green', delivered: 'green', paid_full: 'green', lost: 'red', unsubscribed: 'red',
};
export const STATUS_LABEL = (s: string) => { const t = s.replace(/_/g, ' ').replace(/followup/, 'follow-up'); return t[0].toUpperCase() + t.slice(1); };
export function StatusTag({ status }: { status: string }) {
  return <Tag tone={STATUS_TONE[status] ?? 'gray'}>{STATUS_LABEL(status)}</Tag>;
}

export function Empty({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="px-5 py-10 text-center">
      <div className="text-sm font-medium">{title}</div>
      {sub && <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted">{sub}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs text-white/65">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-white/55">{hint}</span>}
    </label>
  );
}
