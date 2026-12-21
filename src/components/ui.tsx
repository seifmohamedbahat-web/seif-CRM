import { cn } from '@/lib/util';

export function PageHeader({ title, sub, actions }: { title: string; sub?: string; actions?: React.ReactNode }) {
  return (
    <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {sub && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">{sub}</p>}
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
    <div className="flex items-start justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold">{title}</h2>
        {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function Stat({ label, value, hint, tone = 'default' }: { label: string; value: React.ReactNode; hint?: string; tone?: 'default' | 'good' | 'warn' }) {
  return (
    <div className="card p-5">
      <div className="text-sm text-white/60">{label}</div>
      <div className={cn('mt-2 text-2xl font-semibold tabular-nums', tone === 'good' && 'text-emerald-300', tone === 'warn' && 'text-amber-300')}>{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}

/** A state shown as plain coloured text. No badge shapes. */
const TONES = { blue: 'text-blue-300', green: 'text-emerald-300', amber: 'text-amber-300', red: 'text-red-300', gray: 'text-white/60' } as const;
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
