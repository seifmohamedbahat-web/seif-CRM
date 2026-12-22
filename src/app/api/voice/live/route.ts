import { NextResponse } from 'next/server';
import { claimVoice, openLine } from '@/lib/agents/live';
import { asFresh } from '@/lib/db';
import { rightNow } from '@/lib/agents/now';
import { getUser } from '@/lib/auth';
import { errMsg } from '@/lib/util';

export const maxDuration = 60;

/** A pass for the live voice. With `claim` it only answers whether this window is the one that talks, with `now` the numbers of the moment. */
export async function POST(req: Request) {
  const u = await getUser();
  if (!u) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { claim?: boolean; now?: boolean; failed?: string; why?: string };
  if (b.claim) return NextResponse.json({ mine: await claimVoice(u.id) });
  if (b.now) return NextResponse.json({ now: await asFresh(() => rightNow(u.role)).catch(() => '') });
  try { return NextResponse.json(await openLine(u, { failed: b.failed && String(b.failed), why: b.why && String(b.why).slice(0, 300) })); } catch (e) { return NextResponse.json({ error: errMsg(e) }, { status: 503 }); }
}
