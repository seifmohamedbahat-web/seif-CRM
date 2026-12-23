import { getUser } from '@/lib/auth';
import { recordingOf } from '@/lib/phone-calls';
import { can } from '@/lib/rbac';

export const dynamic = 'force-dynamic';
/** The recording of a call, played through the CRM so that the address of Bland never reaches the page. Only the owner. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await getUser();
  if (!u || !can(u.role, 'personal')) return new Response('Not here', { status: 403 });
  const url = await recordingOf((await params).id);
  if (!url || !/^https:\/\//.test(url)) return new Response('No recording', { status: 404 });
  const range = req.headers.get('range'), r = await fetch(url, { headers: range ? { range } : {}, signal: AbortSignal.timeout(30_000) });
  if (!r.ok && r.status !== 206) return new Response('Bland did not give the recording', { status: 502 });
  return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'audio/mpeg', 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600', ...(r.headers.get('content-range') && { 'content-range': r.headers.get('content-range')! }), ...(r.headers.get('content-length') && { 'content-length': r.headers.get('content-length')! }) } });
}
