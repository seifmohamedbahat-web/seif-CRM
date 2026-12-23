'use client';
import { useEffect } from 'react';

/** The app window is a small browser of its own, where Google does not know you. A link to Google opens in the browser where you are signed in, with your account chosen. Only on the laptop. */
const GOOGLE = /(^|\.)(google\.com|youtube\.com|gmail\.com)$/i;
export function GoogleLinks() {
  useEffect(() => {
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.origin === location.origin || a.protocol !== 'https:' || !GOOGLE.test(a.hostname)) return;
      e.preventDefault();
      void fetch('/api/go', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: a.href }) }).then((r) => { if (!r.ok) window.open(a.href, '_blank', 'noopener'); }).catch(() => window.open(a.href, '_blank', 'noopener'));
    };
    document.addEventListener('click', click, true);
    return () => document.removeEventListener('click', click, true);
  }, []);
  return null;
}
