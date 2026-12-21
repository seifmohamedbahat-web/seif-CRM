'use client';
import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** Registers the (cache-free) service worker and shows an "Install app" chip when the browser allows installing. */
export function PwaRegister() {
  const [evt, setEvt] = useState<BIP | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    try { if (localStorage.getItem('pwa-dismissed') === '1') setHidden(true); } catch { /* ignore */ }
    const h = (e: Event) => { e.preventDefault(); setEvt(e as BIP); };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);
  if (!evt || hidden) return null;
  return (
    <div className="fixed bottom-24 left-4 z-40 flex items-center gap-1 rounded-full border border-blue-500/30 bg-[#0b0b0c]/95 py-1 pl-4 pr-1 text-xs shadow-glow backdrop-blur sm:bottom-5 sm:left-[276px]">
      <button className="flex items-center gap-2 font-semibold text-blue-200" onClick={async () => { await evt.prompt(); setEvt(null); }}><Download className="h-3.5 w-3.5" />Install Seifo as an app</button>
      <button aria-label="Dismiss" className="rounded-full p-1.5 text-white/40 hover:bg-white/10" onClick={() => { setHidden(true); try { localStorage.setItem('pwa-dismissed', '1'); } catch { /* ignore */ } }}><X className="h-3.5 w-3.5" /></button>
    </div>
  );
}
