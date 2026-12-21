import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { authUrl, linkedinConfigured } from '@/lib/integrations/linkedin';
import { sign } from '@/lib/crypto';

export async function GET() {
  const u = await getUser();
  if (!u || !can(u.role, 'team', 'full')) return NextResponse.redirect(new URL('/login', process.env.APP_URL || 'http://localhost:3000'));
  if (!linkedinConfigured()) return NextResponse.json({ error: 'Set LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET first.' }, { status: 400 });
  return NextResponse.redirect(authUrl(`${u.id}.${sign('linkedin:' + u.id)}`));
}
