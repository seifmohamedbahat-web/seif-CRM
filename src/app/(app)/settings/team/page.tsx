import { pageAccess } from '@/lib/auth';
import { sql } from '@/lib/db';
import { Card, CardHead, PageHeader, Tag } from '@/components/ui';
import { InviteForm, RoleSelect, UserToggle } from '@/components/settings-forms';
import { ROLE_LABEL, ROLES, levelOf, type Resource } from '@/lib/rbac';
import { timeAgo } from '@/lib/util';

export const metadata = { title: 'Team & roles' };
export const dynamic = 'force-dynamic';

const RES: [Resource, string][] = [['leads', 'Leads'], ['messages', 'Sales & messages'], ['content', 'Content'], ['demos', 'Demos & projects'], ['site', 'Your website'], ['money', 'Money'], ['team', 'Team & settings']];
const LVL = { none: '—', view: 'View', edit: 'Edit', full: 'Full' } as const;

export default async function Team() {
  const me = await pageAccess('team', 'full');
  const users = await sql`select id, email, name, role, status, last_login_at from users order by status = 'pending' desc, created_at`;
  return (
    <>
      <PageHeader title="Team and roles" sub="Roles are enforced in the database layer, in every server action, and again before every agent tool runs." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHead title="People" />
          <ul className="divide-y divide-white/[0.06]">
            {users.map((u) => (
              <li key={u.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><span className="text-sm font-semibold">{u.name || u.email}</span>{u.status !== 'active' && <Tag tone={u.status === 'disabled' ? 'red' : 'amber'}>{u.status === 'pending' ? 'wants access' : u.status}</Tag>}</div><div className="mt-0.5 font-mono text-xs text-white/60" dir="ltr">{u.email} · {u.last_login_at ? `seen ${timeAgo(u.last_login_at)}` : 'never logged in'}</div></div>
                <div className="flex items-center gap-2"><RoleSelect id={u.id} role={u.role} self={u.id === me.id} /><UserToggle id={u.id} status={u.status} self={u.id === me.id} /></div>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="h-fit"><CardHead title="Invite someone" /><InviteForm /></Card>
        <Card className="lg:col-span-3">
          <CardHead title="Permission matrix" sub="A client builder sees only the leads assigned to them, and never your money, settings or computer." />
          <div className="overflow-x-auto"><table className="w-full min-w-[680px]"><thead><tr className="border-b border-white/[0.07]"><th className="th">Role</th>{RES.map(([, l]) => <th key={l} className="th">{l}</th>)}</tr></thead>
            <tbody className="divide-y divide-white/[0.05]">{ROLES.map((r) => <tr key={r}><td className="td font-semibold">{ROLE_LABEL[r]}</td>{RES.map(([k]) => { const l = levelOf(r, k); return <td key={k} className="td"><Tag tone={l === 'full' ? 'green' : l === 'edit' ? 'blue' : l === 'view' ? 'gray' : 'red'} className={l === 'none' ? 'opacity-40' : ''}>{LVL[l]}</Tag></td>; })}</tr>)}</tbody></table></div>
        </Card>
      </div>
    </>
  );
}
