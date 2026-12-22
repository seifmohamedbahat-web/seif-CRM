import Link from 'next/link';
import { pageAccess } from '@/lib/auth';
import { connectionList } from '@/actions/admin';
import { googleConfigured, googleFile } from '@/lib/integrations/google';
import { linkedinConfigured, linkedinRedirect } from '@/lib/integrations/linkedin';
import { tiktokConfigured, tiktokRedirect } from '@/lib/integrations/tiktok';
import { appUrl, env, fromEnv, signins } from '@/lib/env';
import { isLocal } from '@/lib/local';
import { isStored } from '@/lib/stored-keys';
import { Card, CardHead, PageHeader } from '@/components/ui';
import { CheckAll, ConnRow, GoogleFileButton, MetaWizard, PasteKey, SignInAll, SigninButton } from '@/components/misc-ui';
import { NO_SHAPE } from '@/lib/key-kinds';

export const metadata = { title: 'Connections' };
export const dynamic = 'force-dynamic';

export default async function Connections({ searchParams }: { searchParams: Promise<{ connected?: string; error?: string }> }) {
  await pageAccess('team', 'full');
  const sp = await searchParams;
  const list = await connectionList();
  const groups = Object.entries(Object.groupBy(list, (c) => c.group));
  const done = list.filter((c) => c.configured).length;
  const waiting = list.filter((c) => c.signin && !c.configured && c.id !== 'hunter').map((c) => c.name.replace(/ \(.*/, ''));
  return (
    <>
      <PageHeader title="Connections" sub={`${done} of ${list.length} connected. Keys are encrypted before they are saved. An environment variable with the same name wins.`} />
      {sp.connected && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">Connected: {sp.connected}</div>}
      {sp.error && <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{sp.error}</div>}
      <div className="space-y-4">
        {waiting.length > 0 && <SignInAll names={waiting} />}
        <PasteKey services={Object.entries(NO_SHAPE)} />
        <CheckAll count={done} />
        {groups.map(([g, items]) => (
          <Card key={g}>
            <CardHead title={g} />
            <ul className="divide-y divide-white/[0.06]">
              {items!.map((c) => <ConnRow key={c.id} c={c} extra={isLocal() && (c.id === 'github_hq' || c.id === 'vercel') && !['GITHUB_TOKEN_HQ', 'VERCEL_TOKEN'].some((k) => c.env.includes(k) && (fromEnv(k) || isStored(k))) ? <SigninButton which={c.id === 'vercel' ? 'vercel' : 'github'} on={signins()[c.id === 'vercel' ? 'vercel' : 'github']} /> : c.id === 'google' && !googleConfigured() && googleFile() ? <GoogleFileButton /> : c.id === 'google' && googleConfigured() ? <Link href="/api/google/connect" prefetch={false} className="btn-primary btn-sm">{c.configured ? 'Reconnect' : 'Connect Google'}</Link> : c.id === 'tiktok' && tiktokConfigured() ? <Link href="/api/tiktok/connect" prefetch={false} className="btn-primary btn-sm">{c.configured ? 'Reconnect' : 'Connect TikTok'}</Link> : c.id === 'linkedin' && linkedinConfigured() ? <Link href="/api/linkedin/connect" prefetch={false} className="btn-primary btn-sm">{c.configured ? 'Reconnect' : 'Connect LinkedIn'}</Link> : undefined} />)}
            </ul>
          </Card>
        ))}
        <Card>
          <CardHead title="Connect Facebook + Instagram" sub="Paste once" />
          <MetaWizard connected={!!list.find((c) => c.id === 'meta')?.configured} label={list.find((c) => c.id === 'meta')?.detail} />
        </Card>
        <Card>
          <CardHead title="Webhook URLs" sub="Paste these into the other services" />
          <dl className="divide-y divide-white/[0.06] text-sm">
            {[['Replies (Resend inbound / Instantly / n8n / Zapier)', `${appUrl()}/api/webhooks/reply`, 'Header x-webhook-secret = REPLY_WEBHOOK_SECRET · body {from, subject, body}'], ['Cal.com bookings', `${appUrl()}/api/webhooks/cal`, 'Secret = CAL_WEBHOOK_SECRET'], ['Google OAuth redirect URI', `${appUrl()}/api/google/callback`, 'Add to your Google Cloud OAuth client'], ['TikTok redirect address', tiktokRedirect(), 'Add to your TikTok app under Login Kit'], ['LinkedIn redirect URL', linkedinRedirect(), 'Add to your LinkedIn app, Auth tab'], ['Daily cron', `${appUrl()}/api/cron/daily?stage=all`, env('CRON_SECRET') ? 'Authorization: Bearer CRON_SECRET (Vercel adds it automatically)' : 'Set CRON_SECRET first']].map(([t, u, n]) => (
              <div key={t} className="px-5 py-3.5"><dt className="text-xs font-semibold text-white/70">{t}</dt><dd className="mt-1.5"><code className="break-all font-mono text-xs text-blue-200" dir="ltr">{u}</code><p className="mt-1 text-xs text-white/60">{n}</p></dd></div>
            ))}
          </dl>
        </Card>
      </div>
    </>
  );
}
