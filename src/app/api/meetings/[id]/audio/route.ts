import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { addPart } from '@/lib/meeting-notes';
import { plainError } from '@/lib/util';

export const maxDuration = 120;

/** One piece of a meeting the recorder heard. It is written down and the sound is thrown away. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await getUser();
  if (!u || !can(u.role, 'messages', 'edit')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params, part = Number(new URL(req.url).searchParams.get('part')), type = req.headers.get('content-type') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id) || !Number.isInteger(part) || part < 0 || part > 999 || !type.startsWith('audio/')) return NextResponse.json({ error: 'Not a piece of a recording' }, { status: 400 });
  const sound = Buffer.from(await req.arrayBuffer());
  if (!sound.length || sound.length > 4_000_000) return NextResponse.json({ error: 'This piece is empty or too big' }, { status: 413 });
  try { await addPart(id, part, sound, type.split(';')[0]); return NextResponse.json({ ok: true }); } catch (e) { return NextResponse.json({ error: plainError(e) }, { status: 502 }); }
}
