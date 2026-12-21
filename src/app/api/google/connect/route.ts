import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { authUrl, googleConfigured } from '@/lib/integrations/google';
import { sign } from '@/lib/crypto';

export async function GET() {
  const u = await getUser();
  if (!u || !can(u.role, 'team', 'full')) return NextResponse.redirect(new URL('/login', process.env.APP_URL || 'http://localhost:3000'));
  if (!googleConfigured()) return NextResponse.json({ error: 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET first.' }, { status: 400 });
  return NextResponse.redirect(authUrl(`${u.id}.${sign('google:' + u.id)}`));
}
