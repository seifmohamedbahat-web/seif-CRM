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
  if (!evt || hidden || /^\/(pay|demo|unsubscribe)\//.test(location.pathname)) return null; // never on pages clients see
  return (
    <div className="fixed bottom-[calc(var(--tabs)+0.75rem)] left-4 z-40 flex items-center gap-1 rounded-lg border border-white/15 bg-[#0d0d0e] py-1 pl-4 pr-1 text-xs lg:bottom-5 lg:left-[276px]">
      <button className="flex min-h-9 items-center gap-2 font-semibold" onClick={async () => { await evt.prompt(); setEvt(null); }}><Download className="h-3.5 w-3.5" />Install Seifo CRM as an app</button>
      <button aria-label="Dismiss" className="rounded-md p-2.5 text-white/60 hover:bg-white/10" onClick={() => { setHidden(true); try { localStorage.setItem('pwa-dismissed', '1'); } catch { /* ignore */ } }}><X className="h-3.5 w-3.5" /></button>
    </div>
  );
}
