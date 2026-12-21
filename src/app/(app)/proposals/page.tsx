import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { Card, CardHead, Empty, PageHeader, Stat } from '@/components/ui';
import { ProposalCard, ProposalForm, type Prop } from '@/components/proposal-ui';

export const metadata = { title: 'Proposals' };
export const dynamic = 'force-dynamic';

export default async function Proposals() {
  await pageAccess('proposals', 'view');
  const rows = (await sql`select id, platform, job_title, proposal, fiverr_version, screening_answers, status, created_at from proposals order by created_at desc limit 40`) as unknown as Prop[];
  const sent = rows.filter((r) => ['sent', 'replied', 'won', 'lost'].includes(r.status)).length;
  const won = rows.filter((r) => r.status === 'won').length;
  return (
    <>
      <PageHeader eyebrow="Work" title="Proposal" accent="writer." sub="Paste a job, get a tailored proposal, a shorter Fiverr version and screening answers. You submit it yourself." />
      <div className="mb-4 grid grid-cols-3 gap-3"><Stat label="Drafted" value={rows.length} /><Stat label="Sent" value={sent} /><Stat label="Win rate" value={sent ? `${Math.round((won / sent) * 100)}%` : '—'} tone={won ? 'good' : 'default'} /></div>
      <div className="grid gap-4 xl:grid-cols-[400px_1fr]">
        <Card className="h-fit"><CardHead num="01" title="New proposal" /><ProposalForm /></Card>
        <Card><CardHead num="02" title="History" />{rows.length ? <ul className="divide-y divide-white/[0.06]">{rows.map((p) => <ProposalCard key={p.id} p={p} />)}</ul> : <Empty title="No proposals yet" sub="Paste your first job post on the left." />}</Card>
      </div>
    </>
  );
}
