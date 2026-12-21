import { NextResponse } from 'next/server';
import { env } from '@/lib/env';
import { loadStoredKeys } from '@/lib/stored-keys';
import { safeEqual } from '@/lib/crypto';
import { handleInbound } from '@/lib/agents/outreach';

/** Inbound reply hook. Point your mail provider's inbound webhook (Resend inbound, Instantly, Zapier, n8n…) here.
 *  Header: x-webhook-secret: $REPLY_WEBHOOK_SECRET   Body: { from, subject?, body }  (also accepts text/email_body). */
export async function POST(req: Request) {
  await loadStoredKeys();
  const secret = env('REPLY_WEBHOOK_SECRET');
  const got = req.headers.get('x-webhook-secret') ?? new URL(req.url).searchParams.get('secret') ?? '';
  if (!secret || !safeEqual(got, secret)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const j = (await req.json().catch(() => ({}))) as Record<string, string>;
  const body = j.body ?? j.text ?? j.email_body ?? '';
  const from = j.from ?? j.sender ?? j.lead_email ?? '';
  if (!body || !from) return NextResponse.json({ error: 'from and body are required' }, { status: 400 });
  const r = await handleInbound({ from, subject: j.subject, body });
  return NextResponse.json(r);
}
