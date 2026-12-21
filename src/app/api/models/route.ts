import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { listModels } from '@/lib/ai-models';
import { pick, PROVIDER_NAME } from '@/lib/llm';

export async function GET() {
  if (!(await getUser())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const now = (t: 'chat' | 'code') => { const p = pick(t); return p.provider === 'template' ? PROVIDER_NAME.template : p.model; };
  return NextResponse.json({ groups: await listModels(), current: { chat: now('chat'), code: now('code') } });
}
