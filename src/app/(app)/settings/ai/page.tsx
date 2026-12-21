import { pageAccess } from '@/lib/auth';
import { has } from '@/lib/env';
import { getSettings } from '@/lib/settings';
import { findClaude } from '@/lib/claude-code';
import { isLocal } from '@/lib/local';
import { listVoices } from '@/lib/integrations/elevenlabs';
import { Card, PageHeader } from '@/components/ui';
import { AiForm } from '@/components/ai-ui';
import { errMsg } from '@/lib/util';

export const metadata = { title: 'AI and voice' };
export const dynamic = 'force-dynamic';

export default async function AiSettings() {
  await pageAccess('team', 'full');
  const s = await getSettings();
  const v = has('ELEVENLABS_API_KEY') ? await listVoices().then((voices) => ({ voices, error: null }), (e) => ({ voices: [], error: errMsg(e).slice(0, 200) })) : { voices: [], error: null };
  return (
    <>
      <PageHeader title="AI and voice" sub="Which AI does each job, how Seifo sounds, and what it may do on this computer." />
      <Card className="max-w-3xl"><AiForm ai={s.ai} voice={s.voice} computer={s.computer} voices={v.voices} eleven={v.error} code={{ path: findClaude(), local: isLocal() }} /></Card>
    </>
  );
}
