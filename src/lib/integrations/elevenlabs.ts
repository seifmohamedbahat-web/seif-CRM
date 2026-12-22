import { env } from '../env';
import { jfetch } from './http';
import { access } from './signin';

const BASE = 'https://api.elevenlabs.io';
const headers = async (): Promise<Record<string, string>> => { const a = await access('elevenlabs'); return a.key ? { 'xi-api-key': a.key } : { authorization: `Bearer ${a.token}` }; };

/** With a key: every voice of the account. A sign-in may speak but not read the account's list, so it gets ElevenLabs' own voices, which free accounts can use. */
export async function listVoices(): Promise<{ id: string; name: string }[]> {
  const a = await access('elevenlabs');
  const j = await jfetch<{ voices: { voice_id: string; name: string }[] }>(a.key ? `${BASE}/v2/voices?page_size=100` : `${BASE}/v1/voices`, a.key ? { headers: { 'xi-api-key': a.key } } : {});
  return j.voices.map((v) => ({ id: v.voice_id, name: v.name }));
}

/** ChatGPT's voice, used when only an OpenAI key is connected. */
export async function speakOpenAI(text: string): Promise<ArrayBuffer> {
  const r = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST', headers: { authorization: `Bearer ${env('OPENAI_API_KEY')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: 'ash', input: text.slice(0, 2000), response_format: 'mp3', instructions: 'Warm and quick. Arabic text is Egyptian Arabic: use a natural Cairo accent.' }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error(`OpenAI voice ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.arrayBuffer();
}

/** MP3 of the text. Flash is the low-latency model and speaks Arabic and English. */
export async function speak(text: string, voiceId: string): Promise<ReadableStream<Uint8Array>> {
  const voice = voiceId || (await listVoices())[0]?.id;
  if (!voice) throw new Error('No voice in this ElevenLabs account');
  const r = await fetch(`${BASE}/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
    method: 'POST', headers: { ...(await headers()), 'content-type': 'application/json' },
    body: JSON.stringify({ text: text.slice(0, 1500), model_id: 'eleven_flash_v2_5', language_code: /[\u0600-\u06FF]/.test(text) ? 'ar' : 'en' }),
  });
  if (!r.ok || !r.body) throw new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.body;
}
