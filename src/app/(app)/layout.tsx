import { requireUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { sql } from '@/lib/db';
import { activeProvider } from '@/lib/llm';
import { logoutAction } from '@/actions/auth';
import { Sidebar, type NavGroup } from '@/components/nav';
import { SeifoDock } from '@/components/seifo-dock';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const r = u.role;
  const [{ n: pending }] = can(r, 'messages', 'view') ? await sql`select count(*)::int n from messages where status = 'draft' and direction = 'out'` : [{ n: 0 }];
  const groups: NavGroup[] = ([
    { title: 'Overview', items: [{ href: '/dashboard', label: 'Dashboard', icon: 'dashboard' as const }] },
    {
      title: 'Sales',
      items: [
        ...(can(r, 'leads') ? [{ href: '/leads', label: 'Leads', icon: 'leads' as const }, ...(r !== 'client_builder' ? [{ href: '/leads/pipeline', label: 'Pipeline', icon: 'pipeline' as const }] : [])] : []),
        ...(can(r, 'messages') ? [{ href: '/outreach', label: 'Outreach', icon: 'outreach' as const, badge: pending }, { href: '/meetings', label: 'Meetings', icon: 'meetings' as const }] : []),
        ...(can(r, 'money') ? [{ href: '/money', label: 'Money', icon: 'money' as const }] : []),
      ],
    },
    {
      title: 'Agents',
      items: [
        ...(can(r, 'agents') ? [{ href: '/agents', label: 'Agent hub', icon: 'agents' as const }] : []),
        { href: '/seifo', label: 'Seifo voice', icon: 'seifo' as const },
        ...(can(r, 'demos', 'edit') ? [{ href: '/builder', label: 'Builder', icon: 'builder' as const }] : []),
      ],
    },
    {
      title: 'Work',
      items: [
        ...(can(r, 'content') ? [{ href: '/content', label: 'Content', icon: 'content' as const }] : []),
        ...(can(r, 'proposals') ? [{ href: '/proposals', label: 'Proposals', icon: 'proposals' as const }] : []),
        ...(can(r, 'demos') ? [{ href: '/projects', label: 'Client projects', icon: 'projects' as const }] : []),
        ...(can(r, 'analytics') ? [{ href: '/analytics', label: 'Analytics', icon: 'analytics' as const }] : []),
      ],
    },
    ...(can(r, 'team', 'full')
      ? [{ title: 'Admin', items: [
          { href: '/settings/connections', label: 'Connections', icon: 'connections' as const },
          { href: '/settings/site', label: 'Brand & site', icon: 'site' as const },
          { href: '/settings/team', label: 'Team & roles', icon: 'team' as const },
          { href: '/settings/activity', label: 'Activity log', icon: 'activity' as const },
        ] }]
      : []),
  ] as NavGroup[]).filter((g) => g.items.length);

  return (
    <div className="bg-grid min-h-screen">
      <Sidebar groups={groups} user={u} logout={logoutAction} />
      <main className="lg:pl-[260px]">
        <div className="mx-auto w-full max-w-[1280px] px-4 pb-28 pt-6 sm:px-8 sm:pt-10">{children}</div>
      </main>
      <SeifoDock provider={activeProvider()} />
    </div>
  );
}
