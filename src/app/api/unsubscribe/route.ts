import { NextResponse } from 'next/server';
import { parseUnsubscribeToken, unsubscribeCompany } from '@/lib/agents/outreach';

/** RFC 8058 one-click unsubscribe (List-Unsubscribe-Post). POST /api/unsubscribe?t=<token> */
export async function POST(req: Request) {
  const id = parseUnsubscribeToken(new URL(req.url).searchParams.get('t') ?? '');
  if (!id) return NextResponse.json({ error: 'Invalid token' }, { status: 400 });
  await unsubscribeCompany(id, 'one-click');
  return NextResponse.json({ ok: true });
}
