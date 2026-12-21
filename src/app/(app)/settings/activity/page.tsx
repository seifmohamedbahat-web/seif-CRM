import { pageAccess } from '@/lib/auth';
import { sql } from '@/lib/db';
import { Card, Empty, PageHeader, Pill } from '@/components/ui';
import { fmtDate } from '@/lib/util';

export const metadata = { title: 'Activity log' };
export const dynamic = 'force-dynamic';

export default async function Activity({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  await pageAccess('team', 'full');
  const { who } = await searchParams;
  const rows = await sql`select * from activity_log where (${who ?? null}::text is null or actor_type = ${who ?? null}) order by created_at desc limit 200`;
  return (
    <>
      <PageHeader eyebrow="Admin" title="Activity" accent="log." sub="Every action by you, your team and the agents. Append-only." />
      <div className="mb-3 flex gap-1.5">{[['', 'All'], ['user', 'People'], ['agent', 'Agents'], ['system', 'System']].map(([k, l]) => <a key={k} href={k ? `?who=${k}` : '?'} className={`pill !px-3 !py-1.5 ${(who ?? '') === k ? 'border-blue-500/40 bg-blue-500/15 text-blue-200' : 'border-white/10 text-white/50'}`}>{l}</a>)}</div>
      <Card>
        {rows.length === 0 ? <Empty title="Nothing logged yet" /> : (
          <ul className="divide-y divide-white/[0.05]">{rows.map((a) => <li key={a.id} className="flex items-center gap-3 px-5 py-3 text-sm"><Pill tone={a.actor_type === 'agent' ? 'cyan' : a.actor_type === 'system' ? 'gray' : 'blue'}>{a.actor_type}</Pill><span className="min-w-0 flex-1 truncate"><span className="text-white/55">{a.actor}</span> {a.action}</span><span className="shrink-0 font-mono text-[11px] text-white/35">{fmtDate(a.created_at)}</span></li>)}</ul>
        )}
      </Card>
    </>
  );
}
