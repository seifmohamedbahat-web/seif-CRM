import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { has } from '@/lib/env';
import { hear } from '@/lib/llm';
import { plainError } from '@/lib/util';

export const maxDuration = 60;

/** What was said, in the language it was said in. The sound is not kept. */
export async function POST(req: Request) {
  if (!(await getUser())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!has('GEMINI_API_KEY')) return NextResponse.json({ error: 'Paste your free Gemini key in Connections, then Seifo can hear you' }, { status: 503 });
  const type = req.headers.get('content-type') ?? '', sound = Buffer.from(await req.arrayBuffer());
  if (!type.startsWith('audio/') || !sound.length || sound.length > 3_000_000) return NextResponse.json({ error: 'No sound arrived' }, { status: 400 });
  try { return NextResponse.json({ text: await hear(sound, type.split(';')[0]) }); } catch (e) { return NextResponse.json({ error: plainError(e) }, { status: 502 }); }
}
