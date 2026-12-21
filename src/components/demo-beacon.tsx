'use client';
import { useEffect } from 'react';

/** Counts a view once per browser session. JS-only, so crawlers and link-preview bots don't inflate it. */
export function DemoBeacon({ slug, skip }: { slug: string; skip?: boolean }) {
  useEffect(() => {
    if (skip) return;
    try {
      const k = `demo-view:${slug}`;
      if (sessionStorage.getItem(k)) return;
      sessionStorage.setItem(k, '1');
    } catch { /* storage blocked: count anyway */ }
    fetch('/api/demo/view', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slug }), keepalive: true }).catch(() => {});
  }, [slug, skip]);
  return null;
}
