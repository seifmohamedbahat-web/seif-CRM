import { notFound } from 'next/navigation';
import { SeifoBar } from '@/components/seifo-bar';
import { requireUser } from '@/lib/auth';
import { has } from '@/lib/env';
import { isLocal } from '@/lib/local';
import { aiReady } from '@/lib/llm';
import { can } from '@/lib/rbac';
import { getSettings } from '@/lib/settings';

// The CRM finds the window by this title.
export const metadata = { title: { absolute: 'Seifo bar' } };
export const dynamic = 'force-dynamic';

/** Only on the owner's laptop: scripts/desktop.mts opens it. */
export default async function Bar() {
  const u = await requireUser();
  if (!isLocal() || !can(u.role, 'personal')) notFound();
  const s = await getSettings(), c = s.calls;
  const rings = c.phone && has('BLAND_API_KEY') ? null : { daily: c.daily.on ? c.daily.at : null, weekly: c.weekly.on ? c.weekly.at : null, monthly: c.monthly.on ? c.monthly.at : null };
  return <SeifoBar ready={aiReady()} voice={s.voice.liveVoice} rings={rings} />;
}
