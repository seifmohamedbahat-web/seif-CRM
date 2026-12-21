import { NextResponse, type NextRequest } from 'next/server';
import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { exchangeCode } from '@/lib/integrations/tiktok';
import { safeEqual, sign } from '@/lib/crypto';
import { appUrl } from '@/lib/env';
import { logActivity, userActor } from '@/lib/activity';
import { errMsg } from '@/lib/util';

export async function GET(req: NextRequest) {
  const u = await getUser();
  const q = req.nextUrl.searchParams;
  const back = (m: string) => { const r = NextResponse.redirect(`${appUrl()}/settings/connections?${m}`); r.cookies.delete({ name: 'tt_verifier', path: '/api/tiktok' }); return r; };
  if (!u || !can(u.role, 'team', 'full')) return NextResponse.redirect(`${appUrl()}/login`);
  const [id, sig] = (q.get('state') ?? '').split('.');
  if (id !== u.id || !safeEqual(sig ?? '', sign('tiktok:' + u.id))) return back('error=state');
  if (q.get('error')) return back('error=' + encodeURIComponent(q.get('error_description') || q.get('error')!));
  try {
    const name = await exchangeCode(q.get('code') ?? '', req.cookies.get('tt_verifier')?.value ?? '');
    await logActivity(userActor(u), `connected TikTok (${name})`, 'integration');
    return back('connected=TikTok');
  } catch (e) {
    return back('error=' + encodeURIComponent(errMsg(e)));
  }
}
