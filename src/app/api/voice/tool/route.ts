import { NextResponse } from 'next/server';
import { liveTool } from '@/lib/agents/live';
import { getUser } from '@/lib/auth';

export const maxDuration = 300;

/** Runs what the live voice asked for, as the person who is signed in. What needs a yes is only announced. */
export async function POST(req: Request) {
  const u = await getUser();
  if (!u) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { name?: unknown; args?: unknown; straight?: unknown } | null;
  if (typeof b?.name !== 'string') return NextResponse.json({ error: 'Which tool?' }, { status: 400 });
  return NextResponse.json(await liveTool(u, b.name, b.args && typeof b.args === 'object' && !Array.isArray(b.args) ? b.args as Record<string, unknown> : {}, b.straight === true));
}
