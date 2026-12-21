import { requireUser } from '@/lib/auth';
import { activeProvider } from '@/lib/llm';
import { getSettings } from '@/lib/settings';
import { Card, PageHeader } from '@/components/ui';
import { SeifoConsole } from '@/components/seifo-console';

export const metadata = { title: 'Seifo voice' };

export default async function SeifoPage() {
  await requireUser();
  const s = await getSettings();
  return (
    <>
      <PageHeader eyebrow="Agents" title="Talk to" accent={`${s.brand.agent}.`} sub="Your voice agent. It runs inside the CRM with the same permissions as you: leads, demos, outreach, content and site changes." />
      <Card className="mx-auto max-w-3xl overflow-hidden"><SeifoConsole mode="page" name={s.brand.agent} provider={activeProvider()} /></Card>
    </>
  );
}
