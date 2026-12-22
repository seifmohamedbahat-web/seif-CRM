import { openPage } from '@/lib/auth';
import { has } from '@/lib/env';
import { getSettings } from '@/lib/settings';
import { aiNote, aiNow } from '@/lib/llm';
import { isLocal } from '@/lib/local';
import { alwaysOn } from '@/lib/app-window';
import { startsWithWindows } from '@/lib/autostart';
import { listVoices } from '@/lib/integrations/elevenlabs';
import { Card, PageHeader } from '@/components/ui';
import { AiForm } from '@/components/ai-ui';
import { errMsg } from '@/lib/util';

export const metadata = { title: 'AI and voice' };
export const dynamic = 'force-dynamic';

export default async function AiSettings() {
  await openPage('/settings/ai');
  const s = await getSettings();
  const v = has('ELEVENLABS_API_KEY') ? await listVoices().then((voices) => ({ voices, error: null }), (e) => ({ voices: [], error: errMsg(e).slice(0, 200) })) : { voices: [], error: null };
  return (
    <>
      <PageHeader title="AI and voice" sub="The AI behind everything, how Seifo sounds, and what it may do on this computer." />
      <Card className="max-w-3xl"><AiForm ai={{ model: aiNow()?.model ?? null, note: aiNote() }} voice={s.voice} computer={s.computer} voices={v.voices} eleven={v.error} local={isLocal()} starts={startsWithWindows() && alwaysOn()} /></Card>
    </>
  );
}
