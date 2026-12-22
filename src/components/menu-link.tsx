'use client';
import Link from 'next/link';
import { useEffect, useState, type ComponentProps } from 'react';

/** A link of the menu. The page is loaded while the pointer is on its way to the click, so it is there at once. */
export function MenuLink({ after, ...p }: ComponentProps<typeof Link> & { /** Load it by itself this many seconds after the start. */ after?: number }) {
  const [near, setNear] = useState(false), go = () => setNear(true);
  useEffect(() => { if (after === undefined) return; const t = setTimeout(() => setNear(true), after * 1000); return () => clearTimeout(t); }, [after]);
  return <Link {...p} prefetch={near ? true : null} onPointerEnter={go} onFocus={go} onTouchStart={go} />;
}
