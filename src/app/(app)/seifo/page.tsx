import { requireUser } from '@/lib/auth';
import { aiReady } from '@/lib/llm';
import { getSettings } from '@/lib/settings';
import { Card, PageHeader } from '@/components/ui';
import { SeifoConsole } from '@/components/seifo-console';

export const metadata = { title: 'Ask Seifo' };

export default async function SeifoPage() {
  await requireUser();
  const s = await getSettings();
  return (
    <>
      <PageHeader title={`Ask ${s.brand.agent}`} sub="Your voice agent. It runs inside the CRM with the same permissions as you: leads, demos, outreach, meetings, money, content, your Google files, and this computer." />
      <Card className="mx-auto max-w-3xl overflow-hidden"><SeifoConsole mode="page" name={s.brand.agent} ready={aiReady()} /></Card>
    </>
  );
}
