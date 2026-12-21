import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { news } from '@/lib/news';

/** What Seifo reads out after "Hey Seif, wake up". */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || !can(u.role, 'team', 'full')) return NextResponse.json({ error: 'Only the owner can hear the news' }, { status: 403 });
  const q = new URL(req.url).searchParams, since = new Date(q.get('since') ?? '');
  return NextResponse.json(await news(u.name || u.email, q.get('lang') === 'en-US' ? 'en-US' : 'ar-EG', isNaN(since.getTime()) ? null : since));
}
