import { NextResponse } from 'next/server';
import { askApp, barPlace, keepBarPlace, readAsk } from '@/lib/app-window';
import { getUser } from '@/lib/auth';
import { hands } from '@/lib/hands';
import { isLocal } from '@/lib/local';
import { can } from '@/lib/rbac';

const num = (v: unknown, most: number) => Math.max(0, Math.min(most, Number(v) || 0));
/** The bar asks for its place on the desktop, or for the window of the CRM. Only the owner, only on the laptop. */
export async function POST(req: Request) {
  const u = await getUser();
  if (!u || !can(u.role, 'personal') || !isLocal() || process.platform !== 'win32') return NextResponse.json({ error: 'Not here' }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { place?: Record<string, unknown>; open?: unknown; move?: unknown; up?: unknown };
  try {
    if (b.place) { const p = b.place; return NextResponse.json({ ok: (await hands('bar', { w: num(p.w, 800), h: num(p.h, 600), top: num(p.top, 200), side: num(p.side, 40), round: num(p.round, 100), up: p.up === true, ...barPlace() })).done }); }
    if (b.move) { const to = await hands('bar_move', { up: b.up === true }, 25_000); if (to.x !== null && to.y !== undefined) keepBarPlace({ x: to.x, y: to.y }); return NextResponse.json({ ok: true }); }
    const ask = readAsk(`open ${String(b.open ?? '')}`), win = (await hands('windows')).find((w) => /(^| · )Seifo CRM$/.test(w.title) && /^(chrome|msedge)$/i.test(w.app));
    // An open window comes to the front, and the bar already told it which page. A closed one is opened by the app that keeps both.
    if (win) await hands('show', { id: win.id, how: 'front' }); else await askApp(`open ${ask.do === 'open' ? ask.path : '/dashboard'}`);
    return NextResponse.json({ ok: true });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'It did not work' }, { status: 500 }); }
}
