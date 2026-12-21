import Link from 'next/link';
export default function NotFound() {
  return (
    <main className="bg-grid flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <div className="eyebrow">404</div>
      <h1 className="mt-3 text-5xl font-black tracking-tight">Nothing <span className="text-gradient">here.</span></h1>
      <p className="mt-3 text-sm text-muted">That page doesn&apos;t exist, or you don&apos;t have access to it.</p>
      <Link href="/dashboard" className="btn-primary mt-6">Back to dashboard</Link>
    </main>
  );
}
