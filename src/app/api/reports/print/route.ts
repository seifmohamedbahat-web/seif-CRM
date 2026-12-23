import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { reportsOf, span, type Report } from '@/lib/reports';

export const dynamic = 'force-dynamic';
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** A clean white page of the reports that opens the print window. "Save as PDF" there makes the file, and Arabic comes out right because the browser draws it. */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || !can(u.role, 'money')) return new Response('Not here', { status: 403 });
  const q = new URL(req.url).searchParams, kind = q.get('kind'), from = q.get('from');
  const all: Report[] = [...(await reportsOf('weekly', 200)), ...(await reportsOf('monthly', 60))].sort((a, b) => b.from.localeCompare(a.from));
  const list = kind && from ? all.filter((r) => r.kind === kind && r.from === from) : all;
  if (!list.length) return new Response('No such report', { status: 404 });
  const body = list.map((r) => `<section><h2>${r.kind === 'weekly' ? 'Week' : 'Month'}: ${esc(span(r))}</h2><p dir="auto" class="t">${esc(r.report)}</p><h3>Plan for the next ${r.kind === 'weekly' ? 'week' : 'month'}</h3><ol dir="auto">${r.plan.map((p) => `<li>${esc(p)}</li>`).join('')}</ol><p class="m">Written ${esc(new Date(r.made).toISOString().slice(0, 16).replace('T', ' '))}</p></section>`).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Seifo CRM reports${kind && from ? `, ${esc(from)}` : ''}</title><style>
body{font:14px/1.6 system-ui,Segoe UI,Arial,sans-serif;color:#111;background:#fff;margin:32px auto;max-width:780px;padding:0 16px}h1{font-size:22px;border-bottom:3px solid #2563eb;padding-bottom:6px}h2{font-size:17px;margin:0 0 8px}h3{font-size:13px;color:#2563eb;margin:14px 0 4px}.t{white-space:pre-wrap;margin:0}.m{color:#666;font-size:12px}section{break-inside:avoid-page;margin:22px 0;padding-bottom:14px;border-bottom:1px solid #ddd}.bar{margin-bottom:16px}@media print{.bar{display:none}body{margin:0}}</style></head><body><div class="bar"><button onclick="print()">Print or save as PDF</button></div><h1>Seifo CRM reports</h1>${body}<script>addEventListener('load',()=>setTimeout(()=>print(),400))</script></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
