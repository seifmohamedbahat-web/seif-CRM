import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { find } from '@/lib/find';

export const dynamic = 'force-dynamic';
/** The search at the top: clients, deals and invoices that fit a few letters. Each role finds only what it may open. */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json({ found: await find(new URL(req.url).searchParams.get('q') ?? '', u.role, u.id) });
}
