'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft, Search } from 'lucide-react';
import { Modal } from './modal';
import { cn } from '@/lib/util';

/** Other words for a page, so it is found by what you call it. */
const ALSO: Record<string, string> = {
  '/dashboard': 'home الرئيسية داشبورد', '/leads': 'ليدز عملاء محتملين', '/leads/pipeline': 'بايبلاين مراحل', '/clients': 'كلاينت عملاء', '/followups': 'متابعة فولو اب', '/meetings': 'ميتنج اجتماعات calendar', '/consultations': 'كونسلتيشن استشارات cal.com',
  '/outreach': 'اوتريتش ايميل رسايل email', '/finances': 'فلوس فاينانس payments bank بنك دفع', '/expenses': 'مصاريف اشتراكات subscriptions profit', '/projects': 'ديلز مشاريع projects', '/proposals': 'عروض بروبوزال', '/content': 'كونتنت بوستات videos', '/analytics': 'اناليتكس ارقام numbers',
  '/reports': 'تقارير خطط plans week month', '/seifo': 'سيفو chat ai', '/agents': 'ايجنتس', '/settings/connectors': 'كونكتورز ربط keys', '/settings/ai': 'صوت voice', '/settings/notifications': 'اشعارات نوتيفيكيشن', '/settings/site': 'براند portfolio', '/settings/team': 'فريق roles partner', '/settings/activity': 'سجل log',
};
/** Goes to any page from any page: press it, or Ctrl and K, type a few letters and press Enter. */
export function Jump({ items }: { items: { href: string; label: string }[] }) {
  const router = useRouter(), [open, setOpen] = useState(false), [q, setQ] = useState(''), [at, setAt] = useState(0), box = useRef<HTMLInputElement>(null);
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setQ(''); setAt(0); setOpen(true); } }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, []);
  useEffect(() => { if (open) box.current?.focus(); }, [open]);
  const t = q.trim().toLowerCase(), list = items.filter((i) => `${i.label} ${ALSO[i.href] ?? ''}`.toLowerCase().includes(t));
  const go = (href?: string) => { if (!href) return; setOpen(false); router.push(href); };
  return (
    <>
      <button type="button" onClick={() => { setQ(''); setAt(0); setOpen(true); }} aria-label="Go to a page" className="flex items-center gap-2 rounded-lg border border-line2 px-3 py-1.5 text-xs text-white/70 transition-colors hover:bg-tint2 hover:text-white"><Search className="h-4 w-4" aria-hidden /><span className="hidden sm:inline">Go to a page</span><kbd className="hidden font-sans text-white/45 lg:inline">Ctrl K</kbd></button>
      {open && (
        <Modal title="Go to a page" onClose={() => setOpen(false)}>
          <input ref={box} className="field" dir="auto" value={q} placeholder="Type a few letters" aria-label="Page" onChange={(e) => { setQ(e.target.value); setAt(0); }}
            onKeyDown={(e) => { if (e.key === 'Enter') go(list[at]?.href); else if (e.key === 'ArrowDown') { e.preventDefault(); setAt((n) => Math.min(n + 1, list.length - 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((n) => Math.max(n - 1, 0)); } }} />
          <ul className="mt-3 max-h-[50vh] overflow-y-auto">{list.map((i, n) => <li key={i.href}><button type="button" onClick={() => go(i.href)} onPointerEnter={() => { setAt(n); router.prefetch(i.href); }} className={cn('w-full rounded-lg px-3 py-2.5 text-left text-sm', n === at ? 'bg-brand text-white' : 'text-white/80')}>{i.label}</button></li>)}</ul>
          {!list.length && <p className="px-3 py-6 text-center text-sm text-white/60">No page with this name</p>}
        </Modal>
      )}
    </>
  );
}
/** The app window has no back arrow of its own. */
export function Back() {
  const router = useRouter(), path = usePathname(), [can, setCan] = useState(false), first = useRef(path);
  useEffect(() => { if (path !== first.current) setCan(true); }, [path]);
  return <button type="button" aria-label="Back" disabled={!can} onClick={() => router.back()} className="rounded-lg p-2 text-white/70 transition-colors hover:bg-tint2 hover:text-white disabled:opacity-30"><ArrowLeft className="h-4 w-4" /></button>;
}
