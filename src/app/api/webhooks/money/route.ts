import { NextResponse } from 'next/server';
import { arrived, moneySecretOk, readMoneyMessage } from '@/lib/money-in';

/** Your phone sends "money arrived" messages here (see docs/CONNECT.md). Header x-webhook-secret, or ?secret= in the address.
 *  Body: { from, text } as JSON or a form, or the plain message. Anything that is not money arriving is dropped, not saved. */
export async function POST(req: Request) {
  const q = new URL(req.url).searchParams;
  if (!moneySecretOk(req.headers.get('x-webhook-secret') ?? q.get('secret') ?? '')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const raw = await req.text();
  if (raw.length > 8000) return NextResponse.json({ error: 'Too long' }, { status: 413 });
  let f: Record<string, unknown> = {};
  if (/^\s*\{/.test(raw)) { try { f = JSON.parse(raw); } catch { return NextResponse.json({ error: 'Bad JSON' }, { status: 400 }); } }
  else f = (req.headers.get('content-type') ?? '').includes('form-urlencoded') ? Object.fromEntries(new URLSearchParams(raw)) : { text: raw };
  const text = [f.text, f.message, f.body, f.content].find((v) => typeof v === 'string' && v.trim()) as string | undefined;
  if (!text) return NextResponse.json({ error: 'text is required' }, { status: 400 });
  const m = readMoneyMessage(text, [f.from, f.sender, f.title, f.app].filter((v) => typeof v === 'string').join(' '));
  return NextResponse.json(m ? { money: true, saved: await arrived(m) } : { money: false });
}
