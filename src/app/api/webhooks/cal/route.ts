import { NextResponse } from 'next/server';
import { createHmac } from 'node:crypto';
import { env } from '@/lib/env';
import { loadStoredKeys } from '@/lib/stored-keys';
import { safeEqual } from '@/lib/crypto';
import { sql } from '@/lib/db';
import { logActivity, SYSTEM } from '@/lib/activity';

type CalPayload = { triggerEvent: string; payload: { uid?: string; title?: string; startTime?: string; attendees?: { email: string; name?: string }[]; metadata?: { videoCallUrl?: string }; videoCallData?: { url?: string }; additionalNotes?: string } };

/** Cal.com webhook: booking created → lead becomes meeting_booked (+ meetings row). Verifies x-cal-signature-256 (HMAC-SHA256). */
export async function POST(req: Request) {
  const raw = await req.text();
  await loadStoredKeys();
  const secret = env('CAL_WEBHOOK_SECRET');
  if (!secret) return NextResponse.json({ error: 'CAL_WEBHOOK_SECRET not set' }, { status: 503 });
  const sig = req.headers.get('x-cal-signature-256') ?? '';
  if (!safeEqual(sig, createHmac('sha256', secret).update(raw).digest('hex'))) return NextResponse.json({ error: 'Bad signature' }, { status: 401 });
  const { triggerEvent, payload: p } = JSON.parse(raw) as CalPayload;
  const email = p.attendees?.[0]?.email?.toLowerCase();
  const [ct] = email ? await sql`select company_id from contacts where lower(email) = ${email} limit 1` : [];
  const companyId = ct?.company_id ?? null;
  const link = p.videoCallData?.url ?? p.metadata?.videoCallUrl ?? null;

  if (triggerEvent === 'BOOKING_CREATED' || triggerEvent === 'BOOKING_RESCHEDULED') {
    await sql`insert into meetings (company_id, title, starts_at, link, attendee_email, source, external_id)
      values (${companyId}, ${p.title ?? 'Demo review'}, ${p.startTime ?? null}, ${link}, ${email ?? null}, 'cal.com', ${p.uid ?? null})
      on conflict (external_id) do update set starts_at = excluded.starts_at, link = excluded.link, cancelled = false, company_id = coalesce(meetings.company_id, excluded.company_id)`;
    if (companyId) {
      await sql`update companies set status = 'meeting_booked', updated_at = now() where id = ${companyId} and status in ('new','researched','demo_ready','contacted','followup_1','followup_2','replied')`;
      await sql`update messages set status = 'skipped' where company_id = ${companyId} and direction = 'out' and status in ('draft','approved')`;
    }
    await logActivity(SYSTEM, `meeting ${triggerEvent === 'BOOKING_CREATED' ? 'booked' : 'rescheduled'} via Cal.com`, 'company', companyId ?? undefined, { startTime: p.startTime });
  } else if (triggerEvent === 'BOOKING_CANCELLED' && p.uid) {
    await sql`update meetings set cancelled = true where external_id = ${p.uid}`;
  } else if (triggerEvent === 'MEETING_ENDED' && p.uid) {
    await sql`update meetings set attended = true where external_id = ${p.uid}`;
  }
  return NextResponse.json({ ok: true });
}
