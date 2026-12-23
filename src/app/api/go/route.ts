import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { openSite } from '@/lib/computer';
import { googleStatus } from '@/lib/integrations/google';
import { isLocal } from '@/lib/local';
import { can } from '@/lib/rbac';

/** Sites of Google open in the browser where the owner is already signed in, not in the little app window. Only on the laptop. */
const GOOGLE = /(^|\.)(google\.com|youtube\.com|gmail\.com)$/i;
export async function POST(req: Request) {
  const u = await getUser();
  if (!u || !can(u.role, 'personal') || !isLocal() || process.platform !== 'win32') return NextResponse.json({ error: 'Not here' }, { status: 403 });
  const { url } = (await req.json().catch(() => ({}))) as { url?: unknown };
  try {
    const t = new URL(String(url));
    if (!/^https:$/.test(t.protocol) || !GOOGLE.test(t.hostname)) return NextResponse.json({ error: 'Only Google pages' }, { status: 400 });
    const g = await googleStatus().catch(() => ({ connected: false } as { connected: boolean; email?: string }));
    if (g.connected && g.email && /^(mail|calendar|drive|docs|sheets|slides|meet|contacts|myaccount)\.google\.com$/.test(t.hostname) && !t.searchParams.has('authuser')) t.searchParams.set('authuser', g.email);
    await openSite(t.href);
    return NextResponse.json({ ok: true });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'It did not open' }, { status: 400 }); }
}
