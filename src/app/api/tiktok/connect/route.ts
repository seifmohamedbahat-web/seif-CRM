import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { authUrl, tiktokConfigured } from '@/lib/integrations/tiktok';
import { randomToken, sign } from '@/lib/crypto';
import { appUrl, isProd } from '@/lib/env';

export async function GET() {
  const u = await getUser();
  if (!u || !can(u.role, 'team', 'full')) return NextResponse.redirect(`${appUrl()}/login`);
  if (!tiktokConfigured()) return NextResponse.json({ error: 'Add the TikTok client key and secret in Connections first.' }, { status: 400 });
  const verifier = randomToken(48);
  const res = NextResponse.redirect(authUrl(`${u.id}.${sign('tiktok:' + u.id)}`, verifier));
  res.cookies.set('tt_verifier', verifier, { httpOnly: true, sameSite: 'lax', secure: isProd() && appUrl().startsWith('https'), maxAge: 600, path: '/api/tiktok' });
  return res;
}
