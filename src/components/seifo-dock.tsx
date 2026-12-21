'use client';
import { useEffect, useState } from 'react';
import { Maximize2, X } from 'lucide-react';
import Link from 'next/link';
import { LogoMark } from './logo';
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
        <div className="fixed bottom-24 right-4 z-50 flex h-[min(640px,calc(100dvh-8rem))] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-white/10 bg-[#0b0b0c] shadow-xl sm:right-6">
          <div className="absolute right-3 top-3 z-10 flex gap-1">
            <Link href="/seifo" className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white" aria-label="Open full screen"><Maximize2 className="h-4 w-4" /></Link>
            <button onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white" aria-label="Close"><X className="h-4 w-4" /></button>
          </div>
          <SeifoConsole provider={provider} />
        </div>
      )}
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Ctrl+J" className="fixed bottom-5 right-4 z-40 flex items-center gap-2.5 rounded-lg border border-white/15 bg-[#0d0d0e] py-2 pl-2 pr-4 text-sm font-medium hover:bg-[#161617] sm:right-6">
        <LogoMark size={28} />Ask Seifo
      </button>
    </>
  );
}
