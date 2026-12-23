'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft, History, Search, X } from 'lucide-react';
import { Modal } from './modal';
import { cn } from '@/lib/util';

/** Other words for a page, so it is found by what you call it. */
const ALSO: Record<string, string> = {
  '/dashboard': 'home الرئيسية داشبورد', '/leads': 'ليدز عملاء محتملين', '/leads/pipeline': 'بايبلاين مراحل', '/clients': 'كلاينت عملاء', '/followups': 'متابعة فولو اب', '/meetings': 'ميتنج اجتماعات calendar', '/consultations': 'كونسلتيشن استشارات cal.com',
  '/outreach': 'اوتريتش ايميل رسايل email', '/invoices': 'فواتير فاتورة انفويس invoice paid unpaid مدفوع', '/calls': 'مكالمات كولز تسجيل calls recording', '/finances': 'فلوس فاينانس payments bank بنك دفع', '/expenses': 'مصاريف اشتراكات subscriptions profit', '/projects': 'ديلز مشاريع projects', '/content': 'كونتنت بوستات videos', '/analytics': 'اناليتكس ارقام numbers',
  '/reports': 'تقارير خطط plans week month', '/seifo': 'سيفو chat ai', '/agents': 'ايجنتس', '/settings/connectors': 'كونكتورز ربط keys', '/settings/ai': 'صوت voice', '/settings/notifications': 'اشعارات نوتيفيكيشن', '/settings/site': 'براند portfolio', '/settings/team': 'فريق roles partner', '/settings/activity': 'سجل log',
};
type Found = { kind: string; label: string; sub: string | null; href: string };
const KEY = 'seifo.searches';
const kept = (): string[] => { try { const l = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(l) ? l.filter((x) => typeof x === 'string').slice(0, 8) : []; } catch { return []; } };
/** Finds a page, a client, a deal or an invoice from any page: press it, or Ctrl and K, type a few letters and press Enter. What was searched is kept, and each one has its X. */
export function Jump({ items }: { items: { href: string; label: string }[] }) {
  const router = useRouter(), [open, setOpen] = useState(false), [q, setQ] = useState(''), [at, setAt] = useState(0), [past, setPast] = useState<string[]>([]), [found, setFound] = useState<Found[]>([]), box = useRef<HTMLInputElement>(null);
  const show = () => { setQ(''); setAt(0); setFound([]); setPast(kept()); setOpen(true); };
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); show(); } }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, []);
  useEffect(() => { if (open) box.current?.focus(); }, [open]);
  const t = q.trim().toLowerCase(), pages = t ? items.filter((i) => `${i.label} ${ALSO[i.href] ?? ''}`.toLowerCase().includes(t)) : items;
  useEffect(() => {
    if (!open || t.length < 2) { setFound([]); return; }
    const c = new AbortController(), w = setTimeout(() => { fetch(`/api/find?q=${encodeURIComponent(q.trim())}`, { signal: c.signal }).then((r) => (r.ok ? r.json() : null)).then((j: { found?: Found[] } | null) => setFound(j?.found ?? [])).catch(() => {}); }, 160);
    return () => { clearTimeout(w); c.abort(); };
  }, [q, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows: { label: string; sub?: string | null; kind?: string; href: string }[] = [...found.map((f) => ({ ...f })), ...pages.map((p) => ({ label: p.label, href: p.href, kind: 'Page' }))];
  const remember = (word: string) => { const w = word.trim(); if (w.length < 2) return; try { localStorage.setItem(KEY, JSON.stringify([w, ...kept().filter((x) => x.toLowerCase() !== w.toLowerCase())].slice(0, 8))); } catch { /* storage may be blocked */ } };
  const forget = (w: string) => { const l = kept().filter((x) => x !== w); try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* storage may be blocked */ } setPast(l); };
  const go = (href?: string) => { if (!href) return; if (t && !href.startsWith('/settings') ) remember(q); setOpen(false); router.push(href); };
  return (
    <>
      <button type="button" onClick={show} aria-label="Search" className="flex h-11 w-[min(46vw,420px)] items-center gap-3 rounded-xl border border-line2 bg-surface px-4 text-left text-sm text-white/70 transition-colors hover:border-white/30 hover:text-white lg:w-[420px]"><Search className="h-5 w-5 shrink-0 text-brand-400" aria-hidden /><span className="min-w-0 flex-1 truncate">Search a client, a deal, an invoice or a page</span><kbd className="hidden font-sans text-xs text-white/45 xl:inline">Ctrl K</kbd></button>
      {open && (
        <Modal title="Search" onClose={() => setOpen(false)}>
          <input ref={box} className="field h-12 text-base" dir="auto" value={q} placeholder="Type a name, a number or a page" aria-label="Search" onChange={(e) => { setQ(e.target.value); setAt(0); }}
            onKeyDown={(e) => { if (e.key === 'Enter') go(rows[at]?.href); else if (e.key === 'ArrowDown') { e.preventDefault(); setAt((n) => Math.min(n + 1, rows.length - 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((n) => Math.max(n - 1, 0)); } }} />
          {!t && past.length > 0 && <div className="mt-4"><div className="mb-1 px-1 text-xs text-white/50">You searched for</div><ul>{past.map((w) => <li key={w} className="flex items-center rounded-lg hover:bg-tint"><button type="button" onClick={() => { setQ(w); setAt(0); box.current?.focus(); }} className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left text-sm text-white/80"><History className="h-4 w-4 shrink-0 text-white/40" aria-hidden /><span dir="auto" className="truncate">{w}</span></button><button type="button" onClick={() => forget(w)} aria-label={`Remove ${w} from the list`} className="mr-1 rounded-md p-2 text-white/50 hover:bg-tint2 hover:text-white"><X className="h-4 w-4" /></button></li>)}</ul></div>}
          <ul className="mt-3 max-h-[50vh] overflow-y-auto">{rows.map((i, n) => <li key={`${i.href}${i.kind}${i.label}`}><button type="button" onClick={() => go(i.href)} onPointerEnter={() => { setAt(n); router.prefetch(i.href); }} className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm', n === at ? 'bg-brand text-white' : 'text-white/80')}><span dir="auto" className="min-w-0 flex-1 truncate">{i.label}{i.sub && <span className={n === at ? 'text-white/80' : 'text-white/50'}>, {i.sub}</span>}</span><span className={cn('shrink-0 text-xs', n === at ? 'text-white/80' : 'text-white/45')}>{i.kind}</span></button></li>)}</ul>
          {!rows.length && <p className="px-3 py-6 text-center text-sm text-white/60">Nothing with this name</p>}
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
