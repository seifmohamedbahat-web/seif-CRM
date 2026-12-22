import { Card, CardHead, Empty } from './ui';
import { Funnel } from './charts';
import type { bySteps, Conversion, splitBy } from '@/lib/stats';

export const hours = (h: number | null) => (h === null ? '—' : h < 1 ? 'under an hour' : h < 48 ? `${Math.round(h)} ${Math.round(h) === 1 ? 'hour' : 'hours'}` : `${Math.round(h / 24)} days`);

/** From the first message to a client. Every share is of everybody you wrote to. */
export const Conversions = ({ t }: { t: Conversion }) => (
  <Funnel of="first" stages={[{ label: 'Wrote to', value: t.contacted }, { label: 'Opened demo', value: t.opened }, { label: 'Answered', value: t.replied }, { label: 'Interested', value: t.interested }, { label: 'Meeting', value: t.meetings }, { label: 'Client', value: t.clients }]} />
);

/** The same rates for each group. The count stands beside the rate, because 100% of one lead means nothing. */
export function SplitTable({ title, sub, rows, name = (n) => n }: { title: string; sub?: string; rows: ReturnType<typeof splitBy>; name?: (n: string) => string }) {
  const cell = (rate: number, n: number) => <td className="td whitespace-nowrap px-2 text-right tabular-nums last:pr-4">{n ? <>{rate}% <span className="text-xs text-white/50">{n}</span></> : <span className="text-white/35">0</span>}</td>;
  return (
    <Card>
      <CardHead title={title} sub={sub} />
      {!rows.length ? <Empty title="No messages in these dates" /> : (
        <div className="overflow-x-auto"><table className="w-full min-w-[400px]"><thead><tr className="border-b border-white/[0.07]"><th className="th">{' '}</th>{['Leads', 'Opened', 'Answered', 'Meeting', 'Client'].map((h) => <th key={h} className="th px-2 text-right last:pr-4">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-white/[0.05]">{rows.slice(0, 10).map((r) => <tr key={r.name}><td dir="auto" className="td max-w-[150px] truncate" title={name(r.name)}>{name(r.name)}</td><td className="td px-2 text-right tabular-nums">{r.contacted}</td>{cell(r.openRate, r.opened)}{cell(r.replyRate, r.replied)}{cell(r.meetingRate, r.meetings)}{cell(r.clientRate, r.clients)}</tr>)}</tbody></table></div>
      )}
    </Card>
  );
}
export function StepTable({ rows }: { rows: ReturnType<typeof bySteps> }) {
  return (
    <Card>
      <CardHead title="Which message gets the answer" sub="An answer belongs to the last message before it" />
      {!rows.length ? <Empty title="No messages in these dates" /> : (
        <table className="w-full"><thead><tr className="border-b border-white/[0.07]"><th className="th">Message</th><th className="th text-right">Leads</th><th className="th text-right">Answers</th><th className="th text-right">Rate</th></tr></thead>
          <tbody className="divide-y divide-white/[0.05]">{rows.map((r) => <tr key={r.step}><td className="td">{r.step === 0 ? 'First message' : r.step === 9 ? 'Your reply' : `Follow-up ${r.step}`}</td><td className="td text-right tabular-nums">{r.sent}</td><td className="td text-right tabular-nums">{r.replies}</td><td className="td text-right font-medium tabular-nums">{r.rate}%</td></tr>)}</tbody></table>
      )}
    </Card>
  );
}
