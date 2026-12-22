'use server';
import { revalidatePath } from 'next/cache';
import { requireAccess } from '@/lib/auth';
import { userActor } from '@/lib/activity';
import { findVideos } from '@/lib/media';
import { analyzeVideo, postFromVideo } from '@/lib/agents/video';
import { socialReport } from '@/lib/agents/social';
import { safe } from './safe';

export async function findVideosAction(name: string) {
  return safe(async () => { await requireAccess('personal', 'full'); return findVideos(name, 12); });
}
export async function analyzeVideoAction(ref: string) {
  return safe(async () => { const u = await requireAccess('personal', 'full'); const r = await analyzeVideo(ref, userActor(u)); revalidatePath('/content'); return r; }, 'The Content agent is watching it');
}
export async function postFromVideoAction(id: string, platforms: string[]) {
  return safe(async () => { const u = await requireAccess('content', 'edit'); const r = await postFromVideo(id, platforms, u.name); revalidatePath('/content'); return r; }, 'Post made. Approve it below, then publish');
}
export async function socialReportAction() {
  return safe(async () => { await requireAccess('content', 'full'); const r = await socialReport(); revalidatePath('/content'); return r; });
}
