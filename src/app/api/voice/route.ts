import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { has } from '@/lib/env';
import { getSettings } from '@/lib/settings';
import { speak, speakOpenAI } from '@/lib/integrations/elevenlabs';
import { errMsg } from '@/lib/util';

/** Speech for an answer. ElevenLabs first, then ChatGPT. 204 = neither is connected, so the browser uses its own voice. */
export async function POST(req: Request) {
  if (!(await getUser())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const eleven = has('ELEVENLABS_API_KEY');
  if (!eleven && !has('OPENAI_API_KEY')) return new Response(null, { status: 204 });
  const { text } = (await req.json().catch(() => ({}))) as { text?: string };
  if (!text?.trim()) return NextResponse.json({ error: 'No text' }, { status: 400 });
  try {
    return new Response(eleven ? await speak(text, (await getSettings()).voice.elevenVoice) : await speakOpenAI(text), { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' } });
  } catch (e) { return NextResponse.json({ error: errMsg(e) }, { status: 502 }); }
}
