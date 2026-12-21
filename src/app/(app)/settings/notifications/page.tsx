import Link from 'next/link';
import { pageAccess } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { noteSender, ownerEmail } from '@/lib/notify';
import { linksArePublic, publicUrl } from '@/lib/local';
import { Card, CardHead, PageHeader } from '@/components/ui';
import { DeviceToggle, NotifyForm } from '@/components/notify-ui';

export const metadata = { title: 'Notifications' };
export const dynamic = 'force-dynamic';

export default async function Notifications() {
  await pageAccess('team', 'full');
  const [s, via, to] = await Promise.all([getSettings(), noteSender(), ownerEmail()]);
  return (
    <>
      <PageHeader title="Notifications" sub="The bell at the top always shows everything. Choose here what also reaches your phone and your inbox." />
      <div className="grid max-w-5xl items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHead title="Email" sub={via === 'gmail' ? 'Sent from your own Gmail' : via ? `Sent with ${via === 'resend' ? 'Resend' : 'your SMTP server'}` : undefined} />
          {!via && <p className="border-b border-white/[0.07] px-5 py-3 text-sm text-amber-200">Nothing can send email yet. Connect Google or add a Resend key in <Link className="underline" href="/settings/connections">Connections</Link>.</p>}
          <NotifyForm value={s.notify} fallback={to ?? ''} />
        </Card>
        <div className="space-y-4">
          <Card><CardHead title="This device" sub="Works even when the CRM is closed" /><div className="p-5"><DeviceToggle /></div></Card>
          <Card>
            <CardHead title="On your phone" />
            {linksArePublic() ? (
              <ol className="list-decimal space-y-2 p-5 ps-9 text-sm text-white/75">
                <li>Open <span dir="ltr" className="break-all font-mono text-xs text-blue-200">{publicUrl()}</span> on the phone and log in.</li>
                <li>Android (Chrome): menu, then Install app. iPhone (Safari): Share, then Add to Home Screen.</li>
                <li>Open the app from its icon, come back to this page and press Turn on for this device.</li>
              </ol>
            ) : <p className="p-5 text-sm text-white/75">The CRM runs only on this computer, so a phone cannot reach it yet. Run <code className="font-mono text-xs text-blue-200">npm run online</code> in the project folder once. It walks you through Supabase and Vercel.</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
