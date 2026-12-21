import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { runChat, saveSession, type UiMsg } from '@/lib/agents/chat';

export const maxDuration = 300;

export async function POST(req: Request) {
  const u = await getUser();
  if (!u) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { messages?: UiMsg[]; sessionId?: string | null; voice?: boolean; builder?: boolean; model?: string } | null;
  const history = (body?.messages ?? []).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string');
  if (!history.length) return NextResponse.json({ error: 'No messages' }, { status: 400 });
  const out = await runChat(u, history, { voice: !!body?.voice, builder: !!body?.builder, model: typeof body?.model === 'string' ? body.model : null });
  const all: UiMsg[] = [...history, { role: 'assistant', content: out.reply, steps: out.steps }];
  const sessionId = await saveSession(u.id, body?.sessionId ?? null, all).catch(() => null);
  return NextResponse.json({ ...out, sessionId });
}
