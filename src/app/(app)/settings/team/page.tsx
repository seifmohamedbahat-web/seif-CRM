import { openPage } from '@/lib/auth';
import { look as sql } from '@/lib/db';
import { devices } from '@/lib/devices';
import { isLocal } from '@/lib/local';
import { menuFor } from '@/lib/menu';
import { can, ROLE_LABEL, ROLES, rolesToGive, type Role } from '@/lib/rbac';
import { Card, CardHead, PageHeader, Tag } from '@/components/ui';
import { AddRole, DeviceButtons, RoleSelect, UserToggle } from '@/components/team-ui';
import { timeAgo } from '@/lib/util';

export const metadata = { title: 'Team and roles' };
export const dynamic = 'force-dynamic';

const STATE = { waiting: ['amber', 'Waiting for you'], allowed: ['green', 'Allowed'], refused: ['red', 'Refused'] } as const;

export default async function Team() {
  const me = await openPage('/settings/team'), mine = can(me.role, 'personal'), roles = rolesToGive(me.role);
  const [users, phones] = await Promise.all([sql`select id, email, name, role, status, last_login_at from users order by role = 'owner' desc, status = 'pending' desc, created_at`, mine ? devices() : []]);
  return (
    <>
      <PageHeader title="Team and roles" sub="Everybody sees only the pages of their role, and their agent can do only what belongs to it." />
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHead title="People" />
            <ul className="divide-y divide-line">
              {users.map((u) => {
                const fixed = u.id === me.id || u.role === 'owner' || !roles.includes(u.role as Role);
                return (
                  <li key={u.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><bdi className="text-sm font-semibold">{u.name || u.email}</bdi>{u.status !== 'active' && <Tag tone={u.status === 'disabled' ? 'red' : 'amber'}>{u.status === 'pending' ? 'wants access' : u.status}</Tag>}</div><div className="mt-0.5 truncate font-mono text-xs text-white/60" dir="ltr">{u.email} · {u.last_login_at ? `seen ${timeAgo(u.last_login_at)}` : 'never logged in'}</div></div>
                    {fixed ? <span className="text-sm text-white/70">{ROLE_LABEL[u.role as Role]}</span> : <div className="flex items-center gap-2"><RoleSelect key={u.role} id={u.id} role={u.role} roles={roles} /><UserToggle id={u.id} status={u.status} /></div>}
                  </li>
                );
              })}
            </ul>
          </Card>
          {mine && (
            <Card>
              <CardHead title="Your devices" sub="This laptop is the admin and opens without a login. A phone or another computer of yours comes in only after you allow it here." />
              {phones.length === 0 ? <p className="p-5 text-sm text-muted">Only the laptop so far. To add your phone, open the CRM there and log in. The question then comes up on the laptop.</p> : (
                <ul className="divide-y divide-line">{phones.map((d) => (
                  <li key={d.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1"><div className="flex items-center gap-3 text-sm font-semibold">{d.name}<Tag tone={STATE[d.status][0]}>{STATE[d.status][1]}</Tag></div><div className="mt-0.5 text-xs text-white/60">{d.last_seen_at ? `Last login ${timeAgo(d.last_seen_at)}` : d.asked_at ? `Asked ${timeAgo(d.asked_at)}` : 'Not used yet'}</div></div>
                    {isLocal() ? <DeviceButtons key={d.status} id={d.id} status={d.status} /> : <span className="text-xs text-white/60">Change it on the laptop</span>}
                  </li>
                ))}</ul>
              )}
            </Card>
          )}
          <Card>
            <CardHead title="What each role opens" />
            <dl className="divide-y divide-line">{ROLES.map((r) => <div key={r} className="grid gap-1 px-5 py-3.5 sm:grid-cols-[140px_1fr]"><dt className="text-sm font-semibold">{ROLE_LABEL[r]}</dt><dd className="text-sm leading-relaxed text-white/70">{r === 'owner' ? 'Everything, and this laptop' : r === 'partner' ? 'Everything, except your mailbox, your Google files and this laptop' : menuFor(r).flatMap((g) => g.items.map((i) => i.label)).join(', ')}</dd></div>)}</dl>
          </Card>
        </div>
        <Card><CardHead title="Add role" sub="Choose what they may open, then send them the link" /><AddRole roles={roles} /></Card>
      </div>
    </>
  );
}
