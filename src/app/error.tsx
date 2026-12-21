'use client';
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#050505] px-4 text-center">
      <div className="eyebrow">Something broke</div>
      <h1 className="mt-3 text-3xl font-black tracking-tight">This page hit an error.</h1>
      <p className="mt-3 max-w-md break-words font-mono text-xs text-white/40">{error.message}{error.digest ? ` · ${error.digest}` : ''}</p>
      <button onClick={reset} className="btn-primary mt-6">Try again</button>
    </main>
  );
}
