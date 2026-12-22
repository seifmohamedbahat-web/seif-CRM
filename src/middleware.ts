import { NextResponse, type NextRequest } from 'next/server';
import { jwtVerify } from 'jose';

const PUBLIC = ['/login', '/signup', '/setup', '/accept-invite', '/unsubscribe', '/demo', '/pay', '/preview', '/api/webhooks', '/api/cron', '/api/unsubscribe', '/oauth-client.json', '/api/demo', '/favicon.png', '/robots.txt', '/manifest.webmanifest', '/sw.js', '/window.html', '/icons', '/api/open'];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + '/'))) return NextResponse.next();
  const token = req.cookies.get('seifo_session')?.value;
  const secret = new TextEncoder().encode(process.env.AUTH_SECRET || 'dev-only-secret-change-me');
  try {
    if (!token) throw new Error('no token');
    await jwtVerify(token, secret);
    return NextResponse.next();
  } catch {
    if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }
}

export const config = { matcher: ['/((?!api/videos$|_next/static|_next/image|.*\\.(?:svg|png|jpg|jpeg|webp|ico|woff2?|webmanifest)$).*)'] };
