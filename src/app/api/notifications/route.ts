import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { sql } from '@/lib/db';
import { later } from '@/lib/later';
import { syncWallets } from '@/lib/money-in';
import { syncCal } from '@/lib/consultations';
import { notesDue, syncNotes } from '@/lib/meeting-notes';

/** The bell. Owners only: notifications name leads, clients and people asking for access. */
export async function GET() {
  const u = await getUser();
  if (!u || !can(u.role, 'team', 'full')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  await later(() => syncWallets()); // at most every five minutes
  await later(() => syncCal()); // the same
  await later(async () => { if (await notesDue()) await syncNotes(); });
  const items = await sql`select id, kind, title, body, href, read_at, created_at from notifications order by created_at desc limit 30`;
  const [{ unread }] = await sql`select count(*)::int unread from notifications where read_at is null`;
  return NextResponse.json({ items, unread });
}
