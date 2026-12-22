import { NextResponse, type NextRequest } from 'next/server';
import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { begin, isService, SERVICES, type ServiceId } from '@/lib/integrations/signin';
import { encrypt } from '@/lib/crypto';
import { appUrl, has, isProd } from '@/lib/env';
import { errMsg } from '@/lib/util';

const list = (v: string | null) => (v ?? '').split(',').filter(isService);

/** Opens the service's own sign-in page. "all" goes through every service that is not connected yet, one after another. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const u = await getUser(), q = req.nextUrl.searchParams;
  if (!u || !can(u.role, 'team', 'full')) return NextResponse.redirect(`${appUrl()}/login`);
  let { id } = await params, then = list(q.get('then'));
  if (id === 'all') [id = '', ...then] = (Object.keys(SERVICES) as ServiceId[]).filter((x) => x !== 'hunter' && !has(SERVICES[x].key));
  if (!isService(id)) return NextResponse.redirect(`${appUrl()}/settings/connections`);
  try {
    const { url, memo } = await begin(id, u.id, then, list(q.get('bad')));
    const res = NextResponse.redirect(url);
    res.cookies.set('signin', encrypt(JSON.stringify(memo)), { httpOnly: true, sameSite: 'lax', secure: isProd() && appUrl().startsWith('https'), maxAge: 1200, path: '/api/signin' });
    return res;
  } catch (e) {
    return NextResponse.redirect(`${appUrl()}/settings/connections?error=${encodeURIComponent(`${SERVICES[id].name}: ${errMsg(e)}`)}`);
  }
}
