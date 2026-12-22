'use client';
import { useEffect } from 'react';

/** Counts a view once per browser session. JS-only, so crawlers and link-preview bots don't inflate it. */
export function DemoBeacon({ slug, skip, go }: { slug: string; skip?: boolean; /** Where to send the visitor after that. */ go?: string }) {
  useEffect(() => {
    if (go) location.replace(go); // the count below is sent with keepalive, so it survives this
    if (skip) return;
    try {
      const k = `demo-view:${slug}`;
      if (sessionStorage.getItem(k)) return;
      sessionStorage.setItem(k, '1');
    } catch { /* storage blocked: count anyway */ }
    fetch('/api/demo/view', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slug }), keepalive: true }).catch(() => {});
  }, [slug, skip, go]);
  return null;
}
