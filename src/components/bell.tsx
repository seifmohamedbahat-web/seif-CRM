'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell as BellIcon } from 'lucide-react';
import { readNotificationsAction } from '@/actions/notify';
import { useToast } from './toast';
import { DeviceQuestion } from './team-ui';
import { cn, timeAgo } from '@/lib/util';

export type NoteItem = { id: string; kind: string; title: string; body: string | null; href: string | null; read_at: string | null; created_at: string };

export function Bell() {
  const [items, setItems] = useState<NoteItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<{ id: string; name: string }[]>([]);
  const known = useRef<Set<string> | null>(null); // null until the first load, so old items are not announced again
  const box = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const load = useCallback(async () => {
    if (document.hidden && known.current) return; // a hidden window gets the device notification instead
    const j = await fetch('/api/notifications').then((r) => (r.ok ? r.json() : null)).catch(() => null) as { items: NoteItem[]; unread: number; asking: { id: string; name: string }[] } | null;
    if (!j) return;
    if (known.current) j.items.filter((n) => !n.read_at && !known.current!.has(n.id)).slice(0, 3).forEach((n) => toast(n.title));
    known.current = new Set(j.items.map((n) => n.id));
    setItems(j.items); setUnread(j.unread); setAsking(j.asking);
  }, [toast]);
  useEffect(() => {
    void load();
    const t = setInterval(load, 20_000), v = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', v);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', v); };
  }, [load]);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', out); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', esc); };
  }, [open]);
  const read = async (id?: string) => {
    setItems((x) => x.map((n) => (!id || n.id === id ? { ...n, read_at: n.read_at ?? 'now' } : n)));
    setUnread((x) => (id ? Math.max(0, x - 1) : 0));
    await readNotificationsAction(id);
  };
  return (
    <div className="relative" ref={box}>
      {asking[0] && <DeviceQuestion key={asking[0].id} d={asking[0]} onDone={() => setAsking((x) => x.slice(1))} />}
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} className="relative rounded-lg p-2 text-white/70 hover:bg-tint2 hover:text-white">
        <BellIcon className="h-5 w-5" />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[11px] font-semibold leading-[18px] text-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-50 w-[min(380px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-line bg-surface shadow-xl">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="text-sm font-semibold">Notifications</h2>
            {unread > 0 && <button className="text-xs text-white/60 hover:text-white" onClick={() => read()}>Mark all as read</button>}
          </div>
          <ul className="max-h-[min(440px,60dvh)] divide-y divide-line overflow-y-auto">
            {items.map((n) => (
              <li key={n.id}>
                <Link href={n.href || '/dashboard'} onClick={() => { setOpen(false); if (!n.read_at) void read(n.id); }} className="flex gap-3 px-4 py-3 hover:bg-tint">
                  <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.read_at ? 'bg-transparent' : 'bg-blue-400')} />
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className={cn('block text-sm', n.read_at ? 'text-white/70' : 'font-medium')}>{n.title}</span>
                    {n.body && <span dir="auto" className="mt-0.5 line-clamp-2 block whitespace-pre-line text-xs text-white/55">{n.body}</span>}
                    <span className="mt-1 block text-xs text-white/45">{timeAgo(n.created_at)}</span>
                  </span>
                </Link>
              </li>
            ))}
            {!items.length && <li className="px-4 py-8 text-center text-sm text-white/55">Nothing yet. New leads, clients, access requests and finished agent work show up here.</li>}
          </ul>
          <Link href="/settings/notifications" onClick={() => setOpen(false)} className="block border-t border-line px-4 py-3 text-xs text-white/60 hover:text-white">Email, phone and what to be told about</Link>
        </div>
      )}
    </div>
  );
}
