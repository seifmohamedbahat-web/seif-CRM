import { parseUnsubscribeToken, unsubscribeCompany } from '@/lib/agents/outreach';
import { sql } from '@/lib/db';
import { getSettings } from '@/lib/settings';

export const metadata = { title: 'Unsubscribe', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function Unsub({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const id = parseUnsubscribeToken(token);
  const s = await getSettings();
  async function confirm() {
    'use server';
    const cid = parseUnsubscribeToken(token);
    if (cid) await unsubscribeCompany(cid, 'unsubscribe-page');
  }
  const done = id ? (await sql`select unsubscribed from companies where id = ${id}`)[0]?.unsubscribed : false;
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#050505] px-4 text-center">
      <div className="max-w-sm">
        <div className="text-[10px] font-bold uppercase tracking-[0.3em] text-blue-400">{s.brand.name}</div>
        {!id ? <h1 className="mt-4 text-2xl font-black">This link isn&apos;t valid.</h1> : done ? (
          <>
            <h1 className="mt-4 text-3xl font-black tracking-tight">You&apos;re unsubscribed.</h1>
            <p className="mt-3 text-sm text-white/50">You won&apos;t receive any more messages from us. Sorry for the interruption.</p>
          </>
        ) : (
          <form action={confirm}>
            <h1 className="mt-4 text-3xl font-black tracking-tight">Stop these emails?</h1>
            <p className="mt-3 text-sm text-white/50">One click and we&apos;ll never contact you again.</p>
            <button className="mt-6 w-full rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white">Unsubscribe me</button>
          </form>
        )}
      </div>
    </main>
  );
}
