import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { sql } from '@/lib/db';
import { buildFile } from '@/lib/claude-code';
import { isLocal } from '@/lib/local';

const TYPE: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };

/** Shows a site Claude Code built. Local only. The sandbox header keeps its scripts away from the CRM's session. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; path: string[] }> }) {
  const { id, path } = await params;
  const none = () => new Response('Not found', { status: 404 });
  if (!isLocal() || !/^[0-9a-f-]{36}$/i.test(id)) return none();
  const [b] = await sql`select folder from builds where id = ${id} and kind in ('site','demo')`;
  const file = b && buildFile(b.folder, path.map(decodeURIComponent));
  const type = file && TYPE[extname(file).toLowerCase()];
  if (!type) return none();
  return new Response(new Uint8Array(await readFile(file)), { headers: { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': 'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals' } });
}
