'use client';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { AudioLines, Bell as BellIcon, Bot, BriefcaseBusiness, CalendarClock, ChartColumn, FileBarChart, FileText, Clapperboard, FolderKanban, Globe, History, House, LogOut, Menu, MessageSquare, Phone, PhoneCall, Plug, Receipt, Send, SquareKanban, UserCog, Users, Video, Wallet, X, type LucideIcon } from 'lucide-react';
import { LogoMark, Wordmark } from './logo';
import { Back, Jump } from './jump';
import { Clock } from './clock';
import { MenuLink } from './menu-link';
import { Bell } from './bell';
import { cn } from '@/lib/util';

import type { NavGroup } from '@/lib/menu';

/** Phones show the first four of these that this role can open, at the bottom where the thumb is. */
const TABS: [href: string, label: string, Icon: LucideIcon][] = [
  ['/dashboard', 'Home', House], ['/leads', 'Leads', Users], ['/followups', 'Follow-ups', CalendarClock], ['/finances', 'Money', Wallet],
  ['/projects', 'Deals', FolderKanban], ['/content', 'Content', Clapperboard], ['/analytics', 'Analytics', ChartColumn],
];
const ICONS: Record<string, LucideIcon> = {
  '/dashboard': House, '/leads': Users, '/leads/pipeline': SquareKanban, '/clients': BriefcaseBusiness, '/followups': CalendarClock, '/meetings': Video, '/consultations': PhoneCall, '/outreach': Send,
  '/finances': Wallet, '/invoices': FileText, '/calls': Phone, '/expenses': Receipt, '/projects': FolderKanban, '/content': Clapperboard, '/analytics': ChartColumn, '/reports': FileBarChart, '/seifo': MessageSquare, '/agents': Bot,
  '/settings/connectors': Plug, '/settings/ai': AudioLines, '/settings/notifications': BellIcon, '/settings/site': Globe, '/settings/team': UserCog, '/settings/activity': History,
};
const TAB = 'relative flex h-[60px] flex-1 flex-col items-center justify-center gap-1 text-[11px]';

export function Sidebar({ groups, user, logout, bell, warm }: { /** On the laptop every page is loaded behind the first one, so it opens at once. */ warm?: boolean; /** Owners see notifications. */ bell: boolean; groups: NavGroup[]; user: { name: string; email: string; role: string }; logout: () => Promise<void> }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const active = (h: string) => (h === '/leads' ? path === '/leads' || (path.startsWith('/leads/') && !path.startsWith('/leads/pipeline')) : path === h || path.startsWith(h + '/'));
  const all = groups.flatMap((g) => g.items);
  const tabs = TABS.flatMap(([href, label, Icon]) => { const i = all.find((x) => x.href === href); return i ? [{ href, label, Icon, badge: i.badge }] : []; }).slice(0, 4);
  const body = (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-4 pt-5"><Wordmark /></div>
      <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {groups.map((g) => (
          <div key={g.title}>
            <div className="mb-1 px-3 text-xs text-white/45">{g.title}</div>
            <ul className="space-y-px">
              {g.items.map((i) => {
                const on = active(i.href), Icon = ICONS[i.href];
                return (
                  <li key={i.href}>
                    <MenuLink href={i.href} after={warm ? 1.5 + all.indexOf(i) * 0.6 : undefined} onClick={() => setOpen(false)} aria-current={on ? 'page' : undefined}
                      className={cn('flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors', on ? 'bg-brand font-medium text-white' : 'text-white/70 hover:bg-tint2 hover:text-white')}>
                      {Icon && <Icon aria-hidden className={cn('h-4 w-4 shrink-0', on ? 'text-white' : 'text-brand-500')} />}
                      <span className="flex-1 truncate">{i.label}</span>
                      {!!i.badge && <span className={cn('text-xs tabular-nums', on ? 'text-white' : 'text-brand-400')}>{i.badge}</span>}
                    </MenuLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="flex items-center gap-3 border-t border-line px-5 py-4">
        <LogoMark size={32} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{user.name || user.email}</div>
          <div className="truncate text-xs capitalize text-white/45">{user.role.replace('_', ' ')}</div>
        </div>
        <form action={logout}><button className="rounded-lg p-2 text-white/45 transition-colors hover:bg-tint2 hover:text-white" aria-label="Log out"><LogOut className="h-4 w-4" /></button></form>
      </div>
    </div>
  );
  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[240px] border-r border-line bg-side lg:block">{body}</aside>
      <div className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-brand bg-bg px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] lg:ml-[240px] lg:px-8">
        <div className="flex items-center gap-3"><Back /><div className="lg:hidden"><Wordmark /></div><Clock /></div>
        <div className="flex items-center gap-2">
          <Jump items={all.map((i) => ({ href: i.href, label: i.label }))} />
          {bell && <Bell />}
        </div>
      </div>
      <nav data-tabs aria-label="Main pages" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-side pb-[env(safe-area-inset-bottom)] lg:hidden">
        {tabs.map(({ href, label, Icon, badge }) => {
          const on = active(href);
          return (
            <MenuLink key={href} href={href} aria-current={on ? 'page' : undefined} className={cn(TAB, on ? 'font-medium text-white' : 'text-white/60')}>
              <Icon className={cn('h-5 w-5', on && 'text-brand-400')} aria-hidden />{label}
              {!!badge && <span className="absolute left-1/2 top-1.5 ml-1.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] leading-4 text-white">{badge}</span>}
            </MenuLink>
          );
        })}
        <button onClick={() => setOpen(true)} aria-expanded={open} className={cn(TAB, 'text-white/60')}><Menu className="h-5 w-5" aria-hidden />Menu</button>
      </nav>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/70" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[280px] max-w-[85vw] border-r border-line bg-side pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
            <button onClick={() => setOpen(false)} className="absolute right-3 top-[calc(1rem+env(safe-area-inset-top))] rounded-lg p-2 text-white/60 hover:bg-tint2" aria-label="Close menu"><X className="h-5 w-5" /></button>
            {body}
          </aside>
        </div>
      )}
    </>
  );
}
