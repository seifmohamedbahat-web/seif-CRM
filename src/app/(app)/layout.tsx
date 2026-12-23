import { requireUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { menuFor } from '@/lib/menu';
import { look as sql } from '@/lib/db';
import { has } from '@/lib/env';
import { aiReady } from '@/lib/llm';
import { getSettings } from '@/lib/settings';
import { logoutAction } from '@/actions/auth';
import { Sidebar } from '@/components/nav';
import { SeifoDock } from '@/components/seifo-dock';
import { NotifyStrip } from '@/components/notify-ui';
import { Fresh } from '@/components/fresh';
import { GoogleLinks } from '@/components/google-links';
import { changes } from '@/lib/db';
import { isLocal } from '@/lib/local';
import { Recorder } from '@/components/recorder';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const r = u.role;
  const admin = can(r, 'team', 'full');
  const s = await getSettings(), c = s.calls, phone = c.phone && has('BLAND_API_KEY'); // the phone rings then, not the CRM
  const rings = phone ? null : { daily: c.daily.on ? c.daily.at : null, weekly: c.weekly.on ? c.weekly.at : null, monthly: c.monthly.on ? c.monthly.at : null };
  const here = isLocal();
  const [n] = await sql`select (select count(*)::int from messages where status = 'draft' and direction = 'out') drafts,
    (select count(*)::int from followups where done_at is null and due_at < now() + interval '12 hours') due`;
  const groups = menuFor(r, { '/followups': n.due, '/outreach': n.drafts });

  return (
    <div className="min-h-screen">
      <Sidebar warm={here} groups={groups} user={u} logout={logoutAction} bell={admin} />
      <main className="lg:pl-[240px]">
        <div className="mx-auto w-full max-w-[1200px] px-4 pb-[calc(var(--tabs)+7rem)] pt-6 sm:px-8">{admin && <NotifyStrip />}{children}</div>
      </main>
      {here && <Fresh seen={changes()} />}
      {here && can(r, 'personal') && <GoogleLinks />}
      {can(r, 'messages', 'edit') && <Recorder />}
      <SeifoDock ready={aiReady()} voice={s.voice.liveVoice} rings={can(r, 'personal') ? rings : undefined} />
    </div>
  );
}
