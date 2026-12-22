import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { bellFor } from '@/lib/notify';
import { asking } from '@/lib/devices';
import { isLocal } from '@/lib/local';
import { inboxTurn } from '@/lib/inbox';
import { later } from '@/lib/later';
import { syncWallets } from '@/lib/money-in';
import { syncCal } from '@/lib/consultations';
import { notesDue, syncNotes } from '@/lib/meeting-notes';

/** The bell, for the owner and partners: notifications name leads, clients and people asking for access. */
export async function GET() {
  const u = await getUser();
  if (!u || !can(u.role, 'team', 'full')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  await later(() => syncWallets()); // at most every five minutes
  await later(() => syncCal()); // the same
  await later(() => inboxTurn()); // the same
  await later(async () => { if (await notesDue()) await syncNotes(); });
  return NextResponse.json({ ...(await bellFor(u)), asking: isLocal() && can(u.role, 'personal') ? await asking() : [] });
}
