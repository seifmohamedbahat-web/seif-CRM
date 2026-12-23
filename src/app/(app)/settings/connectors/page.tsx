import { openPage } from '@/lib/auth';
import { connectorRows, OWN_SIGNIN } from '@/lib/connectors';
import { connectorHistory } from '@/lib/connector-costs';
import { ConnPayments } from '@/components/connector-pay';
import { can } from '@/lib/rbac';
import { googleConfigured, googleFile } from '@/lib/integrations/google';
import { linkedinConfigured, linkedinRedirect } from '@/lib/integrations/linkedin';
import { tiktokConfigured, tiktokRedirect } from '@/lib/integrations/tiktok';
import { appUrl, env, fromEnv, signins } from '@/lib/env';
import { isLocal, publicUrl } from '@/lib/local';
import { creds } from '@/lib/integrations/meta';
import { isStored } from '@/lib/stored-keys';
import { Card, CardHead, PageHeader } from '@/components/ui';
import { CheckAll, ConnRow, GoogleFileButton, MetaWizard, OauthLink, PasteKey, SignInAll, SigninButton } from '@/components/misc-ui';
import { NO_SHAPE } from '@/lib/key-kinds';
import { WalletBox } from '@/components/money-ui';
import { getSettings } from '@/lib/settings';

export const metadata = { title: 'Connectors' };
export const dynamic = 'force-dynamic';

export default async function Connectors({ searchParams }: { searchParams: Promise<{ connected?: string; error?: string }> }) {
  const user = await openPage('/settings/connectors'), own = can(user.role, 'personal');
  const sp = await searchParams;
  const list = await connectorRows(), history = can(user.role, 'money', 'full') ? await connectorHistory(list) : null, wallets = (await getSettings()).payments.methods.filter((m) => m.type === 'crypto').map(({ id, label, value }) => ({ id, label, value }));
  const meta = list.find((c) => c.id === 'meta'), ownMeta = !!(await creds().catch(() => null));
  const groups = Object.entries(Object.groupBy(list, (c) => c.group));
  const done = list.filter((c) => c.configured).length;
  const waiting = list.filter((c) => c.signin && !c.configured).map((c) => c.name.replace(/ \(.*/, ''));
  return (
    <>
      <PageHeader title="Connectors" sub={`${done} of ${list.length} connected. All of them are free, or have free credits every day or month.`} />
      {sp.connected && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">Connected: {sp.connected}</div>}
      {sp.error && <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{sp.error}</div>}
      <div className="space-y-4">
        {waiting.length > 0 && <SignInAll names={waiting} />}
        <PasteKey services={Object.entries(NO_SHAPE)} />
        <CheckAll count={done} />
        {groups.map(([g, items]) => (
          <Card key={g}>
            <CardHead title={g} />
            <ul className="divide-y divide-line">
              {items!.map((c) => <ConnRow key={c.id} c={c} below={history && <ConnPayments id={c.id} name={c.name} history={history[c.id] ?? []} />} extra={!own && OWN_SIGNIN.has(c.id) ? <span className="self-center text-xs text-white/60">Only the owner signs in here</span> : c.id === 'wallet' ? <WalletBox wallets={wallets} /> : isLocal() && (c.id === 'github_hq' || c.id === 'vercel') && !['GITHUB_TOKEN_HQ', 'VERCEL_TOKEN'].some((k) => c.env.includes(k) && (fromEnv(k) || isStored(k))) ? <SigninButton which={c.id === 'vercel' ? 'vercel' : 'github'} on={signins()[c.id === 'vercel' ? 'vercel' : 'github']} /> : c.id === 'google' && !googleConfigured() && googleFile() ? <GoogleFileButton /> : c.id === 'google' && googleConfigured() ? <OauthLink to="google" name="Google" on={c.configured} ended={c.ended} /> : c.id === 'tiktok' && tiktokConfigured() ? <OauthLink to="tiktok" name="TikTok" on={c.configured} /> : c.id === 'linkedin' && linkedinConfigured() ? <OauthLink to="linkedin" name="LinkedIn" on={c.configured} ended={c.ended} /> : undefined} />)}
            </ul>
          </Card>
        ))}
        <Card>
          <CardHead title={ownMeta || !meta?.configured ? 'Connect Facebook + Instagram' : 'Your own Meta app (not needed)'} sub={ownMeta || !meta?.configured ? 'Paste once' : 'Facebook and Instagram already work through Metricool'} />
          <MetaWizard connected={ownMeta} label={meta?.detail} through={!ownMeta && !!meta?.configured} />
        </Card>
        <Card>
          <CardHead title="Webhook URLs" sub="Paste these into the other services" />
          <dl className="divide-y divide-line text-sm">
            {[['Replies from another mail tool', `${publicUrl()}/api/webhooks/reply`, 'Header x-webhook-secret = REPLY_WEBHOOK_SECRET · body {from, subject, body}'], ['Cal.com bookings', `${publicUrl()}/api/webhooks/cal`, 'Secret = CAL_WEBHOOK_SECRET'], ['Google OAuth redirect URI', `${appUrl()}/api/google/callback`, 'Add to your Google Cloud OAuth client'], ['TikTok redirect address', tiktokRedirect(), 'Add to your TikTok app under Login Kit'], ['LinkedIn redirect URL', linkedinRedirect(), 'Add to your LinkedIn app, Auth tab'], ['Daily cron', `${publicUrl()}/api/cron/daily?stage=all`, env('CRON_SECRET') ? 'Authorization: Bearer CRON_SECRET (Vercel adds it automatically)' : 'Set CRON_SECRET first']].map(([t, u, n]) => (
              <div key={t} className="px-5 py-3.5"><dt className="text-xs font-semibold text-white/70">{t}</dt><dd className="mt-1.5"><code className="break-all font-mono text-xs text-brand-400" dir="ltr">{u}</code><p className="mt-1 text-xs text-white/60">{n}</p></dd></div>
            ))}
          </dl>
        </Card>
      </div>
    </>
  );
}
