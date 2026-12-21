'use client';
import { useEffect, useState } from 'react';
import { Maximize2, X, Mic } from 'lucide-react';
import Link from 'next/link';
import { SeifoConsole } from './seifo-console';

export function SeifoDock({ provider }: { provider: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); setOpen((o) => !o); } if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  return (
    <>
      {open && (
        <div className="fixed bottom-24 right-4 z-50 flex h-[min(640px,calc(100dvh-8rem))] w-[min(420px,calc(100vw-2rem))] animate-fadeup flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#080809]/95 shadow-[0_30px_80px_rgba(0,0,0,.7)] backdrop-blur-xl sm:right-6">
          <div className="absolute right-3 top-3 z-10 flex gap-1">
            <Link href="/seifo" className="rounded-lg p-1.5 text-white/40 hover:bg-white/10 hover:text-white" aria-label="Open full screen"><Maximize2 className="h-4 w-4" /></Link>
            <button onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-white/40 hover:bg-white/10 hover:text-white" aria-label="Close"><X className="h-4 w-4" /></button>
          </div>
          <SeifoConsole provider={provider} />
        </div>
      )}
      <button onClick={() => setOpen((o) => !o)} aria-label="Talk to Seifo (Ctrl+J)" className="group fixed bottom-5 right-4 z-50 flex h-14 w-14 items-center justify-center rounded-full sm:right-6">
        <span className="absolute inset-0 rounded-full bg-gradient-to-br from-blue-400 via-blue-600 to-cyan-400 shadow-glow-lg transition group-hover:scale-105" />
        <span className="absolute inset-[2px] rounded-full bg-[#0b0b0c]" />
        <Mic className="relative h-5 w-5 text-blue-300" />
      </button>
    </>
  );
}
