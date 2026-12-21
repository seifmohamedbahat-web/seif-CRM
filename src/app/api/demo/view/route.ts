import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { logActivity, SYSTEM } from '@/lib/activity';

export async function POST(req: Request) {
  const { slug } = (await req.json().catch(() => ({}))) as { slug?: string };
  if (!slug) return NextResponse.json({ ok: false }, { status: 400 });
  const [d] = await sql`update demos set views = views + 1, last_viewed_at = now(), first_viewed_at = coalesce(first_viewed_at, now()) where slug = ${slug} returning company_id, views`;
  if (d) {
    await sql`update companies set score = least(100, score + 3) where id = ${d.company_id}`;
    if (d.views === 1 || d.views === 3) await logActivity(SYSTEM, d.views >= 3 ? `🔥 demo viewed ${d.views}× — hot lead, call them` : 'demo opened for the first time', 'company', d.company_id);
  }
  return NextResponse.json({ ok: true });
}
