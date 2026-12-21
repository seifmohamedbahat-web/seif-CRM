// Receives a video dropped on the Content page and keeps it in Downloads\Seifo videos. Only on the owner's own computer.
import { createWriteStream, existsSync, mkdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { isLocal } from '@/lib/local';
import { VIDEO } from '@/lib/media';
import { analyzeVideo } from '@/lib/agents/video';
import { userActor } from '@/lib/activity';
import { errMsg } from '@/lib/util';

const MAX = 2_000_000_000;

export async function POST(req: Request) {
  const u = await getUser(); // this path skips the middleware, which would cut large files
  if (!u || !can(u.role, 'team', 'full')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isLocal()) return NextResponse.json({ error: 'Open Seifo CRM on your computer to send it videos.' }, { status: 400 });
  let asked = ''; try { asked = decodeURIComponent(req.headers.get('x-file-name') ?? ''); } catch { /* bad name */ }
  const name = asked.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/^[.\s]+/, '').slice(-140);
  if (!VIDEO.test(name) || !req.body) return NextResponse.json({ error: 'Choose a video file: MP4, MOV, WebM, MKV or AVI.' }, { status: 400 });
  if (Number(req.headers.get('content-length') ?? 0) > MAX) return NextResponse.json({ error: 'That video is over 2 GB.' }, { status: 413 });
  const dir = join(homedir(), 'Downloads', 'Seifo videos'), ext = extname(name), base = name.slice(0, -ext.length).trim() || 'video';
  mkdirSync(dir, { recursive: true });
  let path = join(dir, base + ext);
  for (let i = 2; existsSync(path); i++) path = join(dir, `${base} (${i})${ext}`);
  try {
    let got = 0;
    await pipeline(Readable.fromWeb(req.body as never), async function* (src) { for await (const c of src) { got += c.length; if (got > MAX) throw new Error('That video is over 2 GB.'); yield c; } }, createWriteStream(path, { flags: 'wx' }));
    return NextResponse.json(await analyzeVideo(path, userActor(u)));
  } catch (e) {
    rmSync(path, { force: true }); // half a file is of no use
    return NextResponse.json({ error: errMsg(e) }, { status: 500 });
  }
}
