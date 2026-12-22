'use client';
import { useEffect } from 'react';

const OLD_FILES = /Loading (CSS )?chunk|ChunkLoadError|Failed to find Server Action|dynamically imported module/i;

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // A window that was open while the CRM was updated still asks for the old files. One fresh load fixes that; a second failure is a real error.
  useEffect(() => {
    console.error(error);
    try {
      const last = Number(sessionStorage.getItem('seifo.reloaded') ?? 0);
      if (Date.now() - last > 60_000) { sessionStorage.setItem('seifo.reloaded', String(Date.now())); location.reload(); }
    } catch { /* storage may be blocked: the button still works */ }
  }, [error]);
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#050505] px-4 text-center">
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">This page hit an error.</h1>
      <p className="mt-3 max-w-md break-words font-mono text-xs text-white/60">{OLD_FILES.test(`${error.name} ${error.message}`) ? 'The CRM was updated while this window was open. Press Try again.' : <>{error.message}{error.digest ? ` · ${error.digest}` : ''}</>}</p>
      <div className="mt-6 flex gap-3">
        <button onClick={() => { reset(); location.reload(); }} className="btn-primary">Try again</button>
        <a href="/dashboard" className="btn-ghost">Go to the dashboard</a>
      </div>
    </main>
  );
}
