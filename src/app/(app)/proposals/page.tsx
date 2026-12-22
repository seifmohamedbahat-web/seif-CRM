import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { Card, CardHead, Delta, Empty, PageHeader, Stat, Stats } from '@/components/ui';
import { RangePicker } from '@/components/range-picker';
import { rangeOf, type RangeQuery } from '@/lib/range';
import { proposalStats } from '@/lib/stats';
import { ProposalCard, ProposalForm, type Prop } from '@/components/proposal-ui';

export const metadata = { title: 'Proposals' };
export const dynamic = 'force-dynamic';

export default async function Proposals({ searchParams }: { searchParams: Promise<RangeQuery> }) {
  await pageAccess('proposals', 'view');
  const rows = (await sql`select id, platform, job_title, proposal, fiverr_version, screening_answers, status, created_at from proposals order by created_at desc limit 40`) as unknown as Prop[];
  const range = rangeOf(await searchParams, 90), [p, was] = await Promise.all([proposalStats(range), range.prev ? proposalStats(range.prev) : null]);
  return (
    <>
      <PageHeader title="Proposals" sub="Paste a job, get a tailored proposal, a shorter Fiverr version and screening answers. You submit it yourself." />
      <div className="mb-4"><RangePicker range={range} /></div>
      <Stats className="mb-4">
        <Stat label="Written" value={p.written} delta={was && <Delta now={p.written} before={was.written} />} hint={p.platforms.map((x) => `${x.value} ${x.name}`).join(', ') || undefined} /><Stat label="Sent" value={p.sent} />
        <Stat label="Answered" value={p.sent ? `${p.replyRate}%` : '—'} hint={`${p.replied} of ${p.sent}`} /><Stat label="Won" value={p.sent ? `${p.winRate}%` : '—'} hint={`${p.won} of ${p.sent}`} />
      </Stats>
      <div className="grid gap-4 xl:grid-cols-[400px_1fr]">
        <Card className="h-fit"><CardHead title="New proposal" /><ProposalForm /></Card>
        <Card><CardHead title="History" />{rows.length ? <ul className="divide-y divide-white/[0.06]">{rows.map((p) => <ProposalCard key={p.id} p={p} />)}</ul> : <Empty title="No proposals yet" sub="Paste your first job post on the left." />}</Card>
      </div>
    </>
  );
}
