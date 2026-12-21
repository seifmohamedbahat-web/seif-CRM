import { NextResponse } from 'next/server';
import { env } from '@/lib/env';
import { loadStoredKeys } from '@/lib/stored-keys';
import { safeEqual } from '@/lib/crypto';
import { runStage, type Stage } from '@/lib/agents/pipeline';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

async function handle(req: Request) {
  const secret = env('CRON_SECRET');
  const auth = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!secret || !safeEqual(auth, secret)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  await loadStoredKeys();
  const stage = (new URL(req.url).searchParams.get('stage') ?? 'all') as Stage;
  if (!['research', 'process', 'send', 'brief', 'all'].includes(stage)) return NextResponse.json({ error: 'bad stage' }, { status: 400 });
  return NextResponse.json({ stage, result: await runStage(stage) });
}
export const GET = handle;
export const POST = handle;
