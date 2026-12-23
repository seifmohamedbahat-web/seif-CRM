'use server';
// Invoices, connector payments, talks and the posts shown in Content.
import { revalidatePath } from 'next/cache';
import { requireAccess } from '@/lib/auth';
import { logActivity, userActor } from '@/lib/activity';
import { createInvoice } from '@/lib/invoices';
import { payConnector } from '@/lib/connector-costs';
import { publicUrl } from '@/lib/local';
import { saveTalk } from '@/lib/phone-calls';
import { syncPosts } from '@/lib/agents/social';
import { analyzePost } from '@/lib/post-analysis';
import { startWatch, watchState } from '@/lib/agents/watch-post';
import { safe } from './safe';

const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const refresh = () => revalidatePath('/', 'layout');

export async function createInvoiceAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('money', 'full'), kind = s(fd.get('kind'));
    const r = await createInvoice({ companyId: s(fd.get('company_id')), clientName: s(fd.get('client_name')), projectId: s(fd.get('project_id')), title: s(fd.get('title')) ?? '', amount: Number(fd.get('amount')), currency: s(fd.get('currency')) ?? 'EGP', due: s(fd.get('due')), kind: kind === 'balance' || kind === 'other' ? kind : 'deposit' }, u.name);
    await logActivity(userActor(u), `wrote invoice ${r.no}`, 'expense');
    refresh();
    return { no: r.no, url: `${publicUrl()}/pay/${r.token}` };
  }, 'Invoice created');
}
export async function payConnectorAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('money', 'full'), every = s(fd.get('every'));
    await payConnector({ id: s(fd.get('id')) ?? '', name: s(fd.get('name')) ?? 'Payment', amount: Number(fd.get('amount')), currency: s(fd.get('currency')) ?? 'USD', date: s(fd.get('date')), every: every === 'month' || every === 'year' ? every : 'once', note: s(fd.get('note')) }, u.name);
    await logActivity(userActor(u), `wrote down a payment for ${s(fd.get('name'))}`, 'expense');
    refresh();
  }, 'Added to the history, and to your expenses');
}
/** The words of a talk with Seifo by voice, kept in Calls. Only the owner has such talks. */
export async function saveTalkAction(turns: { role: 'user' | 'assistant'; content: string }[], seconds: number) {
  return safe(async () => {
    await requireAccess('personal', 'full');
    await saveTalk((Array.isArray(turns) ? turns : []).slice(-60).map((t) => ({ role: t?.role === 'user' ? 'user' as const : 'assistant' as const, content: String(t?.content ?? '').slice(0, 4000) })), Number(seconds) || 1);
    revalidatePath('/calls');
  });
}
export async function readMyPostsAction() {
  return safe(async () => { await requireAccess('content', 'full'); const r = await syncPosts(); revalidatePath('/content'); return r; }, 'Read your posts again');
}

export async function analyzePostAction(platform: string, id: string) {
  return safe(async () => { await requireAccess('content'); return analyzePost(platform, id); });
}

/** Seifo watches the video: starts it, or gives what is known. */
export async function watchPostAction(platform: string, id: string, poll = false) {
  return safe(async () => { await requireAccess('content'); return poll ? watchState(platform, id) : startWatch(platform, id); });
}
