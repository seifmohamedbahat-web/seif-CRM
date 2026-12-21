import { LogoMark } from './logo';

export function AuthShell({ eyebrow, title, accent, sub, children }: { eyebrow: string; title: string; accent: string; sub?: string; children: React.ReactNode }) {
  return (
    <main className="bg-grid relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-12">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-blue-600/20 blur-[120px]" />
      <div className="relative w-full max-w-[420px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <LogoMark size={64} />
          <div className="mt-5 text-[10px] font-bold uppercase tracking-[0.34em] text-brand-300">Seif Mohamed</div>
          <div className="eyebrow mt-6">{eyebrow}</div>
          <h1 className="mt-2 text-4xl font-black leading-[1.05] tracking-tight">{title} <span className="text-gradient">{accent}</span></h1>
          {sub && <p className="mt-3 text-sm text-muted">{sub}</p>}
        </div>
        <div className="card p-6 shadow-[0_30px_80px_rgba(0,0,0,.5)]">{children}</div>
      </div>
    </main>
  );
}
