import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { reportsOf, span, type Report } from '@/lib/reports';
import { makeXlsx } from '@/lib/xlsx';

export const dynamic = 'force-dynamic';
/** The reports as an Excel file: one report (kind and first day) or all of them. */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || !can(u.role, 'money')) return new Response('Not here', { status: 403 });
  const q = new URL(req.url).searchParams, kind = q.get('kind'), from = q.get('from');
  const all: Report[] = [...(await reportsOf('weekly', 200)), ...(await reportsOf('monthly', 60))].sort((a, b) => b.from.localeCompare(a.from));
  const list = kind && from ? all.filter((r) => r.kind === kind && r.from === from) : all;
  if (!list.length) return new Response('No such report', { status: 404 });
  const rows = list.map((r) => [r.kind === 'weekly' ? 'Week' : 'Month', r.from, r.to, r.report, r.plan.map((p, i) => `${i + 1}. ${p}`).join('\n'), new Date(r.made).toISOString().slice(0, 16).replace('T', ' ')]);
  const plan = list.flatMap((r) => r.plan.map((p, i) => [r.kind === 'weekly' ? 'Week' : 'Month', span(r), i + 1, p]));
  const file = makeXlsx([
    { name: 'Reports', widths: [10, 12, 12, 90, 60, 18], rows: [['Kind', 'From', 'To', 'Report', 'Plan for the next period', 'Written'], ...rows] },
    { name: 'Plan steps', widths: [10, 30, 6, 90], rows: [['Kind', 'Period', 'Step', 'What to do'], ...plan] },
  ]);
  return new Response(new Uint8Array(file), { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="seifo-reports${kind && from ? `-${kind}-${from}` : ''}.xlsx"`, 'cache-control': 'no-store' } });
}
