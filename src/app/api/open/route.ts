import { NextResponse } from 'next/server';
import { sessionCookie, type SessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { appUrl } from '@/lib/env';
import { takeKey } from '@/lib/house-key';
import { isLocal } from '@/lib/local';

export const dynamic = 'force-dynamic';

/** The desktop icon opens the CRM here: with the key that it gave to its own window, on this computer only. */
export async function POST(req: Request) {
  // A website can point its own name at this computer. Then the name in the request is not ours.
  const ours = isLocal() && req.headers.get('host') === new URL(appUrl()).host;
  const { key } = ours ? await req.json().catch(() => ({})) as { key?: unknown } : {};
  if (!ours || !takeKey(key)) return NextResponse.json({ error: 'Not here' }, { status: 403 });
  const [owner] = await sql`update users set last_login_at = now() where id = (select id from users where role = 'owner' and status = 'active' order by created_at limit 1) returning id, email, name, role`;
  const res = NextResponse.json({ ok: !!owner }); // without an owner the first page is the setup
  if (owner) res.cookies.set(await sessionCookie(owner as unknown as SessionUser, { days: 60 }));
  return res;
}
