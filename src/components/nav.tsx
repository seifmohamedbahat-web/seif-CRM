'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { BarChart3, Bot, CalendarClock, FileText, FolderGit2, Gauge, KanbanSquare, LayoutGrid, LogOut, Megaphone, Menu, Mic, PenSquare, PlugZap, Send, Settings2, Users, UserCog, Wallet, X, History, Wand2 } from 'lucide-react';
import { Wordmark } from './logo';
import { cn } from '@/lib/util';

const ICONS = { dashboard: Gauge, leads: Users, pipeline: KanbanSquare, outreach: Send, meetings: CalendarClock, money: Wallet, agents: Bot, seifo: Mic, builder: Wand2, content: Megaphone, proposals: FileText, projects: FolderGit2, analytics: BarChart3, connections: PlugZap, site: Settings2, team: UserCog, activity: History, demos: LayoutGrid, pen: PenSquare };
export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; badge?: number };
export type NavGroup = { title: string; items: NavItem[] };

export function Sidebar({ groups, user, logout }: { groups: NavGroup[]; user: { name: string; email: string; role: string }; logout: () => Promise<void> }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const active = (h: string) => (h === '/leads' ? path === '/leads' || (path.startsWith('/leads/') && !path.startsWith('/leads/pipeline')) : path === h || path.startsWith(h + '/'));
  const body = (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-5 pt-6"><Wordmark /></div>
      <nav className="min-h-0 flex-1 space-y-6 overflow-y-auto px-3 pb-4">
        {groups.map((g) => (
          <div key={g.title}>
            <div className="mb-2 px-3 text-[9px] font-bold uppercase tracking-[0.3em] text-white/30">{g.title}</div>
            <ul className="space-y-0.5">
              {g.items.map((i) => {
                const Icon = ICONS[i.icon];
                const on = active(i.href);
                return (
                  <li key={i.href}>
                    <Link href={i.href} onClick={() => setOpen(false)} aria-current={on ? 'page' : undefined}
                      className={cn('group relative flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition', on ? 'bg-blue-500/10 text-white' : 'text-white/55 hover:bg-white/[0.04] hover:text-white')}>
                      {on && <span className="absolute -left-3 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-brand-500 shadow-glow" />}
                      <Icon className={cn('h-4 w-4 shrink-0', on ? 'text-brand-400' : 'text-white/40 group-hover:text-white/70')} />
                      <span className="truncate">{i.label}</span>
                      {!!i.badge && <span className="ml-auto rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-bold tabular-nums">{i.badge}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-white/[0.07] p-3">
        <div className="flex items-center gap-3 rounded-xl px-2 py-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-cyan-400 text-sm font-black">{(user.name || user.email)[0]?.toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold">{user.name || user.email}</div>
            <div className="truncate font-mono text-[10px] uppercase tracking-wider text-white/35">{user.role.replace('_', ' ')}</div>
          </div>
          <form action={logout}><button className="rounded-lg p-2 text-white/40 transition hover:bg-white/10 hover:text-white" aria-label="Log out"><LogOut className="h-4 w-4" /></button></form>
        </div>
      </div>
    </div>
  );
  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[260px] border-r border-white/[0.07] bg-[#070708] lg:block">{body}</aside>
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-white/[0.07] bg-[#050505]/90 px-4 py-3 backdrop-blur lg:hidden">
        <Wordmark />
        <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-white/70 hover:bg-white/10" aria-label="Open menu"><Menu className="h-5 w-5" /></button>
      </div>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/70" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[290px] max-w-[85vw] border-r border-white/10 bg-[#070708]">
            <button onClick={() => setOpen(false)} className="absolute right-3 top-4 rounded-lg p-2 text-white/60 hover:bg-white/10" aria-label="Close menu"><X className="h-5 w-5" /></button>
            {body}
          </aside>
        </div>
      )}
    </>
  );
}
