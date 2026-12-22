import { openPage } from '@/lib/auth';
import { aiReady } from '@/lib/llm';
import { AGENT, type Role } from '@/lib/rbac';
import { getSettings } from '@/lib/settings';
import { Card, PageHeader } from '@/components/ui';
import { SeifoConsole } from '@/components/seifo-console';

export const metadata = { title: 'Ask Seifo' };
const SUB: Partial<Record<Role, string>> = {
  owner: 'Your voice agent. It does what you can do: leads, demos, outreach, meetings, money, content, your email, calendar and Google files, and this computer.',
  sales: 'Ask it about leads, messages, follow-ups and meetings, or tell it what to do there. By text and by voice.',
  finance: 'Ask it about payments, expenses, profit, deals and consultations, or tell it what to write down. By text and by voice.',
};

export default async function SeifoPage() {
  const u = await openPage('/seifo');
  const s = await getSettings();
  return (
    <>
      <PageHeader title={AGENT[u.role]} sub={SUB[u.role] ?? 'It runs inside the CRM with the same permissions as you, by text and by voice.'} />
      <Card className="mx-auto max-w-3xl overflow-hidden"><SeifoConsole mode="page" name={s.brand.agent} ready={aiReady()} /></Card>
    </>
  );
}
