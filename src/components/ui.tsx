import { cn } from '@/lib/util';

export function PageHeader({ eyebrow, title, accent, sub, actions }: { eyebrow: string; title: string; accent?: string; sub?: string; actions?: React.ReactNode }) {
  return (
    <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <div className="eyebrow">{eyebrow}</div>
        <h1 className="mt-2 text-3xl font-black leading-[1.05] tracking-tight sm:text-4xl">
          {title} {accent && <span className="text-gradient">{accent}</span>}
        </h1>
        {sub && <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <section className={cn('card', className)}>{children}</section>;
}

export function CardHead({ title, sub, right, num }: { title: string; sub?: string; right?: React.ReactNode; num?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
      <div className="flex min-w-0 items-baseline gap-3">
        {num && <span className="font-mono text-sm font-medium text-brand-500">{num}</span>}
        <div className="min-w-0">
          <h2 className="text-base font-bold tracking-tight">{title}</h2>
          {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
        </div>
      </div>
      {right}
    </div>
  );
}

export function Stat({ label, value, hint, tone = 'default' }: { label: string; value: React.ReactNode; hint?: string; tone?: 'default' | 'good' | 'warn' }) {
  return (
    <div className="card p-5">
      <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/40">{label}</div>
      <div className={cn('mt-3 text-3xl font-black tracking-tight tabular-nums', tone === 'good' && 'text-emerald-300', tone === 'warn' && 'text-amber-300')}>{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}

const TONES: Record<string, string> = {
  blue: 'border-blue-500/30 bg-blue-500/10 text-blue-300',
  green: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  amber: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  red: 'border-red-500/30 bg-red-500/10 text-red-300',
  violet: 'border-violet-500/30 bg-violet-500/10 text-violet-300',
  cyan: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  gray: 'border-white/10 bg-white/[0.04] text-white/60',
};
export function Pill({ tone = 'gray', children, className }: { tone?: keyof typeof TONES; children: React.ReactNode; className?: string }) {
  return <span className={cn('pill', TONES[tone], className)}>{children}</span>;
}

export const STATUS_TONE: Record<string, keyof typeof TONES> = {
  new: 'gray', researched: 'gray', demo_ready: 'cyan', contacted: 'blue', followup_1: 'blue', followup_2: 'blue', replied: 'violet',
  meeting_booked: 'amber', meeting_confirmed: 'amber', deposit_paid: 'green', in_progress: 'green', delivered: 'green', paid_full: 'green', lost: 'red', unsubscribed: 'red',
};
export const STATUS_LABEL = (s: string) => s.replace(/_/g, ' ');
export function StatusPill({ status }: { status: string }) {
  return <Pill tone={STATUS_TONE[status] ?? 'gray'}>{STATUS_LABEL(status)}</Pill>;
}

export function Empty({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.03] font-mono text-sm text-brand-400">&lt;/&gt;</div>
      <div className="text-sm font-bold">{title}</div>
      {sub && <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted">{sub}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.18em] text-white/45">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-white/35">{hint}</span>}
    </label>
  );
}
