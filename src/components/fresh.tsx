'use client';
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';

/** On the laptop a page shows what was read last. When the same questions had another answer a moment later, the page is drawn again, at most twice for each visit. */
export function Fresh({ seen }: { seen: number }) {
  const path = usePathname(), router = useRouter();
  useEffect(() => {
    let known = seen, times = 0, over = false;
    const look = async () => { const r = await fetch('/api/changed').then((x) => (x.ok ? x.json() : null)).catch(() => null) as { n: number } | null; if (over || !r || r.n === known) return; known = r.n; if (times++ < 2) router.refresh(); };
    const t = [900, 2500, 6000].map((ms) => setTimeout(look, ms)); return () => { over = true; t.forEach(clearTimeout); };
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
