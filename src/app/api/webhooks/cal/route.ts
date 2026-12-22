import { NextResponse } from 'next/server';
import { createHmac } from 'node:crypto';
import { env } from '@/lib/env';
import { loadStoredKeys } from '@/lib/stored-keys';
import { safeEqual } from '@/lib/crypto';
import { onCalEvent } from '@/lib/consultations';

/** Cal.com tells the CRM about every booking here. Only messages signed with the shared secret (HMAC-SHA256) are read. */
export async function POST(req: Request) {
  const raw = await req.text();
  await loadStoredKeys();
  const secret = env('CAL_WEBHOOK_SECRET');
  if (!secret) return NextResponse.json({ error: 'CAL_WEBHOOK_SECRET not set' }, { status: 503 });
  if (!safeEqual(req.headers.get('x-cal-signature-256') ?? '', createHmac('sha256', secret).update(raw).digest('hex'))) return NextResponse.json({ error: 'Bad signature' }, { status: 401 });
  const { triggerEvent, payload } = JSON.parse(raw) as { triggerEvent: string; payload?: Parameters<typeof onCalEvent>[1] };
  if (payload) await onCalEvent(triggerEvent, payload); // the test ping of Cal.com has none
  return NextResponse.json({ ok: true });
}
