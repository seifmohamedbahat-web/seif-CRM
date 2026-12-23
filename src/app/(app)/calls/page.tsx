import Link from 'next/link';
import { openPage } from '@/lib/auth';
import { callHistory, costThisMonth } from '@/lib/phone-calls';
import { has } from '@/lib/env';
import { getSettings } from '@/lib/settings';
import { Card, Empty, PageHeader, Stat, Stats } from '@/components/ui';
import { CallRow } from '@/components/calls-history';

export const metadata = { title: 'Calls' };
export const dynamic = 'force-dynamic';

export default async function Calls() {
  await openPage('/calls');
  const [list, spent, s] = await Promise.all([callHistory(), costThisMonth(), getSettings()]), phone = list.filter((c) => c.kind !== 'talk'), talks = list.filter((c) => c.kind === 'talk');
  return (
    <>
      <PageHeader title="Calls" sub="Every call of Seifo to your phone, with its recording and what was said, and every talk you had with Seifo here." actions={<Link href="/settings/notifications" className="btn-ghost btn-sm">When Seifo calls</Link>} />
      <Stats className="mb-4">
        <Stat label="Calls to your phone" value={phone.filter((c) => c.state === 'answered').length} hint={`${phone.filter((c) => c.state === 'missed').length} not answered`} />
        <Stat label="Recorded" value={list.filter((c) => c.recorded).length} hint="Only your own calls, kept on Bland" />
        <Stat label="Talks here" value={talks.length} hint="Words only, no sound is kept" />
        <Stat label="This month" value={`$${spent.toFixed(2)}`} hint={has('BLAND_API_KEY') ? `You allowed $${s.calls.monthlyCap}` : 'Bland is not connected'} />
      </Stats>
      <Card>{list.length === 0 ? <Empty title="No calls yet" sub="The first one comes at the time you chose in Notifications, or press Call my phone now there." /> : <ul>{list.map((c) => <CallRow key={c.id} c={c} />)}</ul>}</Card>
    </>
  );
}
