import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { has } from '@/lib/env';
import { say } from '@/lib/llm';
import { getSettings } from '@/lib/settings';
import { speak } from '@/lib/integrations/elevenlabs';
import { errMsg } from '@/lib/util';

/** Until when ElevenLabs is left alone, because its free credits of the month are used up or it did not answer. */
let quiet = 0;
/** The kind of sound is in a header of its own: download managers such as IDM look for audio/mpeg, and take it away from the page. */
const sound = (body: BodyInit, type: string) => new Response(body, { headers: { 'content-type': 'application/x-seifo', 'x-sound': type, 'cache-control': 'no-store' } });

/** Speech for an answer. ElevenLabs first, then Gemini. 204 = neither is connected, so the browser uses its own voice. */
export async function POST(req: Request) {
  if (!(await getUser())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { text } = (await req.json().catch(() => ({}))) as { text?: string };
  if (!text?.trim()) return NextResponse.json({ error: 'No text' }, { status: 400 });
  let why: unknown;
  if (has('ELEVENLABS_API_KEY') && Date.now() > quiet) try { return sound(await speak(text, (await getSettings()).voice.elevenVoice), 'audio/mpeg'); } catch (e) { why = e; quiet = Date.now() + (/quota|credit|40[13]/i.test(errMsg(e)) ? 60 : 2) * 60_000; console.error('ElevenLabs could not speak:', errMsg(e)); }
  if (has('GEMINI_API_KEY')) try { return sound(new Uint8Array(await say(text)), 'audio/wav'); } catch (e) { why = e; }
  return why ? NextResponse.json({ error: errMsg(why) }, { status: 502 }) : new Response(null, { status: 204 });
}
