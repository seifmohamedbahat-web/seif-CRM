'use client';
import Link from 'next/link';
import { useState, type ComponentProps } from 'react';

/** A link of the menu. The page is loaded while the pointer is on its way to the click, so it is there at once. */
export function MenuLink(p: ComponentProps<typeof Link>) {
  const [near, setNear] = useState(false), go = () => setNear(true);
  return <Link {...p} prefetch={near ? true : null} onPointerEnter={go} onFocus={go} onTouchStart={go} />;
}
