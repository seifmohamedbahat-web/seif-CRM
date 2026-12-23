import { getUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { can } from '@/lib/rbac';

export const dynamic = 'force-dynamic';
/** The small copy of the picture of a post. Instagram's own address stops working after some days. */
export async function GET(_: Request, { params }: { params: Promise<{ platform: string; id: string }> }) {
  const u = await getUser();
  if (!u || !can(u.role, 'content')) return new Response('Not here', { status: 403 });
  const { platform, id } = await params, [p] = await sql`select picture from social_posts where platform = ${platform} and external_id = ${id}`;
  if (!p?.picture) return new Response('No picture', { status: 404 });
  return new Response(new Uint8Array(p.picture), { headers: { 'content-type': 'image/webp', 'cache-control': 'private, max-age=86400' } });
}
