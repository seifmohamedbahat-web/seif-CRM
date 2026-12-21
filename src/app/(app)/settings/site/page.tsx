import { pageAccess } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { Card, CardHead, PageHeader } from '@/components/ui';
import { PasswordForm, SettingsForms } from '@/components/settings-forms';

export const metadata = { title: 'Brand & site' };
export const dynamic = 'force-dynamic';

export default async function SiteSettings() {
  await pageAccess('team', 'full');
  const s = await getSettings();
  return (
    <>
      <PageHeader eyebrow="Admin" title="Brand &" accent="settings." sub="Brand facts, offer, outreach safety rails, repos and voice." />
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card><SettingsForms s={s} /></Card>
        <Card className="h-fit"><CardHead title="Your password" /><PasswordForm /></Card>
      </div>
    </>
  );
}
