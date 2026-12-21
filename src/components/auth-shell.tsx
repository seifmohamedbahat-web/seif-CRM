import { LogoMark } from './logo';

export function AuthShell({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-[400px]">
        <div className="mb-7 flex flex-col items-center text-center">
          <LogoMark size={72} />
          <h1 className="mt-5 text-2xl font-semibold tracking-tight">{title}</h1>
          {sub && <p className="mt-2 text-sm text-muted">{sub}</p>}
        </div>
        <div className="card p-6">{children}</div>
      </div>
    </main>
  );
}
