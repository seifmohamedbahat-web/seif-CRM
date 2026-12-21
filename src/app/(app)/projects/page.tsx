import Link from 'next/link';
import { ExternalLink, FolderOpen, GitBranch, Globe } from 'lucide-react';
import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { Card, Empty, PageHeader, Pill } from '@/components/ui';
import { ProjectControls } from '@/components/misc-ui';
import { fmtDate } from '@/lib/util';

export const metadata = { title: 'Client projects' };
export const dynamic = 'force-dynamic';

export default async function Projects() {
  const u = await pageAccess('demos', 'view');
  const rows = await sql`select p.*, c.name company from client_projects p left join companies c on c.id = p.company_id
    where ${u.role !== 'client_builder'} or c.assigned_to = ${u.id} order by p.created_at desc`;
  return (
    <>
      <PageHeader eyebrow="Work" title="Client" accent="projects." sub="Created automatically when a deposit lands: GitHub repo from the template (in the clients org), Vercel project and Drive folder. On final payment, transfer everything to the client." actions={can(u.role, 'demos', 'edit') && <Link href="/builder" className="btn-primary">Open Builder</Link>} />
      {rows.length === 0 ? <Card><Empty title="No client projects yet" sub="Mark a lead “deposit paid”, then ask the Builder: “create the client project for <name>”." action={<Link href="/builder" className="btn-primary">Open Builder</Link>} /></Card> : (
        <div className="grid gap-4 md:grid-cols-2">
          {rows.map((p) => (
            <Card key={p.id} className="p-5">
              <div className="flex items-start justify-between gap-3"><div><div className="eyebrow">{p.company ?? 'Project'}</div><h2 className="mt-1.5 text-xl font-black tracking-tight">{p.name}</h2></div><Pill tone={p.handed_over ? 'green' : p.status === 'delivered' ? 'green' : p.status === 'review' ? 'amber' : 'blue'}>{p.status.replace('_', ' ')}</Pill></div>
              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                {p.repo_url && <a href={p.repo_url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm"><GitBranch className="h-3.5 w-3.5" />{p.repo}</a>}
                {p.vercel_url && <a href={p.vercel_url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm"><Globe className="h-3.5 w-3.5" />Live site<ExternalLink className="h-3 w-3" /></a>}
                {p.drive_folder_url && <a href={p.drive_folder_url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm"><FolderOpen className="h-3.5 w-3.5" />Drive</a>}
              </div>
              <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/[0.07] pt-4"><span className="font-mono text-[11px] text-white/35">{fmtDate(p.created_at)} · {p.created_by}</span>{can(u.role, 'demos', 'edit') && <ProjectControls id={p.id} status={p.status} handedOver={p.handed_over} />}</div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
