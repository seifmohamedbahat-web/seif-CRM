import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { exchangeCode } from '@/lib/integrations/google';
import { safeEqual, sign } from '@/lib/crypto';
import { appUrl } from '@/lib/env';
import { logActivity, userActor } from '@/lib/activity';
import { errMsg } from '@/lib/util';

export async function GET(req: Request) {
  const u = await getUser();
  const q = new URL(req.url).searchParams;
  const back = (m: string) => NextResponse.redirect(`${appUrl()}/settings/connections?${m}`);
  if (!u || !can(u.role, 'team', 'full')) return NextResponse.redirect(`${appUrl()}/login`);
  const [id, sig] = (q.get('state') ?? '').split('.');
  if (id !== u.id || !safeEqual(sig ?? '', sign('google:' + u.id))) return back('error=state');
  if (q.get('error')) return back('error=' + encodeURIComponent(q.get('error')!));
  try {
    const email = await exchangeCode(q.get('code') ?? '');
    await logActivity(userActor(u), `connected Google (${email})`, 'integration');
    return back('connected=google');
  } catch (e) {
    return back('error=' + encodeURIComponent(errMsg(e)));
  }
}
