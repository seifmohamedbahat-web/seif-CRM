import { requireUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { sql } from '@/lib/db';
import { aiReady } from '@/lib/llm';
import { getSettings } from '@/lib/settings';
import { logoutAction } from '@/actions/auth';
import { Sidebar, type NavGroup } from '@/components/nav';
import type { AddKind } from '@/components/quick-add';
import { SeifoDock } from '@/components/seifo-dock';
import { NotifyStrip } from '@/components/notify-ui';
import { Recorder } from '@/components/recorder';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const r = u.role;
  const owner = can(r, 'team', 'full');
  const crm = can(r, 'leads', 'edit');
  const call = (await getSettings()).voice;
  const [n] = await sql`select (select count(*)::int from messages where status = 'draft' and direction = 'out') drafts,
    (select count(*)::int from followups where done_at is null and due_at < now() + interval '12 hours') due`;
  const groups: NavGroup[] = [
    { title: 'Sales', items: [
      { href: '/dashboard', label: 'Dashboard' },
      ...(can(r, 'leads') ? [{ href: '/leads', label: 'Leads' }] : []),
      ...(can(r, 'leads') && r !== 'client_builder' ? [{ href: '/leads/pipeline', label: 'Pipeline' }, { href: '/clients', label: 'Clients' }] : []),
      ...(crm ? [{ href: '/followups', label: 'Follow-ups', badge: n.due }] : []),
      ...(can(r, 'messages') ? [{ href: '/meetings', label: 'Meetings' }, { href: '/consultations', label: 'Consultations' }, { href: '/outreach', label: 'Outreach', badge: n.drafts }] : []),
    ] },
    { title: 'Business', items: [
      ...(can(r, 'money') ? [{ href: '/finances', label: 'Finances' }] : []),
      ...(can(r, 'money', 'full') ? [{ href: '/expenses', label: 'Expenses' }] : []),
      ...(can(r, 'demos') ? [{ href: '/projects', label: 'Deals' }] : []),
      ...(can(r, 'proposals') ? [{ href: '/proposals', label: 'Proposals' }] : []),
      ...(can(r, 'content') ? [{ href: '/content', label: 'Content' }] : []),
      ...(can(r, 'analytics') ? [{ href: '/analytics', label: 'Analytics' }] : []),
    ] },
    { title: 'Assistant', items: [
      { href: '/seifo', label: 'Ask Seifo' },
      ...(can(r, 'agents') ? [{ href: '/agents', label: 'Agent hub' }] : []),
    ] },
    { title: 'Admin', items: owner ? [
      { href: '/accounts', label: 'My accounts' },
      { href: '/settings/connectors', label: 'Connectors' },
      { href: '/settings/ai', label: 'AI and voice' },
      { href: '/settings/notifications', label: 'Notifications' },
      { href: '/settings/site', label: 'Brand and site' },
      { href: '/settings/team', label: 'Team and roles' },
      { href: '/settings/activity', label: 'Activity log' },
    ] : [] },
  ].filter((g) => g.items.length);
  const add: AddKind[] = [
    ...(crm ? ['lead', 'client', 'followup'] as const : []),
    ...(can(r, 'messages', 'edit') ? ['meeting'] as const : []),
    ...(can(r, 'demos', 'full') ? ['deal'] as const : []),
    ...(can(r, 'money', 'edit') ? ['payment'] as const : []),
    ...(can(r, 'money', 'full') ? ['request', 'expense'] as const : []),
  ];

  return (
    <div className="min-h-screen">
      <Sidebar groups={groups} user={u} add={add} logout={logoutAction} bell={owner} />
      <main className="lg:pl-[240px]">
        <div className="mx-auto w-full max-w-[1200px] px-4 pb-[calc(var(--tabs)+7rem)] pt-6 sm:px-8">{owner && <NotifyStrip />}{children}</div>
      </main>
      {can(r, 'messages', 'edit') && <Recorder />}
      <SeifoDock ready={aiReady()} voice={call.liveVoice} callAt={owner ? (call.dailyCall ? call.callAt : null) : undefined} />
    </div>
  );
}
