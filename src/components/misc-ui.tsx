'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Check, Loader2, PlugZap } from 'lucide-react';
import { ActionButton, ActionForm } from './action';
import { useToast } from './toast';
import { checkAllAction, connectMetaAction, disconnectMetaAction, forgetKeysAction, pasteKeyAction, saveKeysAction, signOutAction, testConnectionAction, useGoogleFileAction, useSigninAction } from '@/actions/admin';
import { syncSocialAction, weeklyReportAction } from '@/actions/crm';
import type { Connector } from '@/lib/connectors';
import { Brand } from './brand';

/** A hidden box for keys. Not a password box, because the browser fills those with your saved CRM login and then offers to save the key in its place. */
const KeyInput = ({ className = '', secret = true, ...p }: React.ComponentProps<'input'> & { secret?: boolean }) => <input type="text" className={`field ${secret ? 'masked ' : ''}${className}`} dir="ltr" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} {...p} />;

/** Any key goes in the same box, or a whole message with many keys in it. */
export function PasteKey({ services }: { services: [name: string, label: string][] }) {
  const [res, setRes] = useState<{ name: string; ok: boolean; text: string }[]>([]);
  return (
    <section className="card p-5">
      <h2 className="text-sm font-semibold">Paste your keys</h2>
      <p className="mt-0.5 text-xs text-muted">One key, or a whole message with many keys in it. The CRM sees which service each one is from, saves it encrypted, and tries it.</p>
      <ActionForm action={pasteKeyAction} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start" onDone={(r) => setRes(r.ok ? (r.data as typeof res) : [{ name: 'Nothing was saved', ok: false, text: r.error }])}>
        <textarea name="key" rows={2} className="field masked min-w-0 flex-1 resize-y" dir="ltr" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Gemini, Google, Shopify, impact.com, Resend, ElevenLabs, Fathom…" aria-label="Keys"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
        <select name="service" className="field sm:w-56" aria-label="Service"><option value="">Find out by itself</option>{services.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button className="btn-primary">Connect</button>
      </ActionForm>
      <ul className="mt-3 space-y-1.5 text-xs empty:hidden" role="status">{res.map((r) => <li key={r.name} className={r.ok ? 'text-emerald-300' : 'text-red-300'}><span className="font-semibold">{r.name}:</span> {r.text}</li>)}</ul>
    </section>
  );
}

/** Really calls every connected service and says which ones answer. */
export function CheckAll({ count }: { count: number }) {
  const [done, setDone] = useState<{ id: string; name: string; ok: boolean; text: string }[]>([]);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setDone([]);
    const r = await checkAllAction().catch(() => ({ ok: false as const, error: 'The CRM did not answer' }));
    setBusy(false);
    if (r.ok) setDone(r.data ?? []); else toast(r.error, false);
  };
  const bad = done.filter((r) => !r.ok).length;
  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-sm font-semibold">Check everything</h2><p className="mt-0.5 text-xs text-muted" aria-live="polite">{busy ? 'Checking… this can take a minute' : done.length ? (bad ? `${done.length - bad} work, ${bad} need you` : `All ${done.length} work`) : `Asks all ${count} connected services for a real answer.`}</p></div>
        <button className="btn-primary btn-sm" disabled={busy} onClick={run}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}Check</button>
      </div>
      {done.length > 0 && <ul className="mt-4 space-y-2 text-sm">{done.map((c) => <li key={c.id} className="flex flex-col gap-0.5 sm:flex-row sm:gap-3"><span className="shrink-0 sm:w-64">{c.name}</span><span className={`min-w-0 break-words ${c.ok ? 'text-emerald-300' : 'text-red-300'}`}>{c.text}</span></li>)}</ul>}
    </section>
  );
}

/** One press, then only Allow on each page. */
export const SignInAll = ({ names }: { names: string[] }) => (
  <section className="card flex flex-wrap items-center justify-between gap-3 p-5">
    <div className="min-w-0"><h2 className="text-sm font-semibold">Connect {names.length === 1 ? names[0] : `${names.length} services`} by signing in</h2><p className="mt-0.5 text-xs text-muted">{names.length === 1 ? 'No key: its own page opens, and you press Allow.' : `${names.join(', ')}. No keys: each one opens its own page, you press Allow, and the next one opens.`}</p></div>
    <a className="btn-primary btn-sm" href="/api/signin/all">Start</a>
  </section>
);

/** A service with its own sign-in page. A connected one needs nothing from you, so it shows a quiet link and no button. */
export const OauthLink = ({ to, name, on, ended }: { to: string; name: string; on: boolean; ended?: boolean }) => (
  <Link href={`/api/${to}/connect`} prefetch={false} className={on ? 'self-center px-1 text-xs text-white/60 underline decoration-white/25 hover:text-white' : 'btn-primary btn-sm'}>{on ? 'Use another account' : ended ? 'Sign in again' : `Connect ${name}`}</Link>
);

export const GoogleFileButton = () => <ActionButton className="btn-primary btn-sm" run={useGoogleFileAction}>Use the file in Downloads</ActionButton>;

export const SigninButton = ({ which, on }: { which: 'github' | 'vercel'; on: boolean }) => (
  <ActionButton className={on ? 'btn-ghost btn-sm' : 'btn-primary btn-sm'} run={() => useSigninAction(which, !on)}>{on ? 'Stop using this computer’s sign-in' : 'Use this computer’s sign-in'}</ActionButton>
);

export function ConnRow({ c, extra, below }: { c: Connector; extra?: React.ReactNode; /** Under the row: what was paid for it. */ below?: React.ReactNode }) {
  const [res, setRes] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const editable = (c.keys ?? []).filter((k) => k.set !== 'env');
  const saved = editable.filter((k) => k.set === 'saved').map((k) => k.name);
  return (
    <li className="px-5 py-4">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Brand id={c.id} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5"><span className="text-sm font-semibold">{c.name}</span><span className={`flex items-center gap-1.5 text-xs ${c.configured ? 'text-emerald-300' : 'text-white/60'}`}><span className={`h-1.5 w-1.5 rounded-full ${c.configured ? 'bg-emerald-400' : 'bg-white/30'}`} />{c.configured ? 'Connected' : 'Not connected'}</span><span className="text-xs text-brand-400">{c.free}</span></div>
          <p className="mt-0.5 text-xs text-muted">{c.detail}</p>
          {!c.configured && !c.signin && <p className="mt-1.5 break-words font-mono text-xs text-white/60">{c.env.join(' · ')}{c.docs && <> · <a className="text-brand-400 hover:underline" target="_blank" rel="noreferrer" href={c.docs}>get key</a></>}</p>}
          {res && <p className={`mt-1.5 text-xs ${res.ok ? 'text-emerald-300' : 'text-red-300'}`}>{res.text}</p>}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {extra}
        {c.signin && !c.configured && <a className="btn-primary btn-sm" href={`/api/signin/${c.signin.id}`}>{c.signin.ended ? 'Sign in again' : 'Sign in'}</a>}
        {c.signin?.on && <ActionButton className="btn-ghost btn-sm" confirm={`Disconnect ${c.name}?`} run={() => signOutAction(c.signin!.id)}>Sign out</ActionButton>}
        {editable.length > (c.signin?.on ? 1 : 0) && <button className={c.configured || c.signin ? 'btn-ghost btn-sm' : 'btn-primary btn-sm'} onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? 'Close' : c.configured ? 'Edit' : c.signin ? 'Use a key' : 'Connect'}</button>}
        {c.configured && <button className="btn-ghost btn-sm" disabled={busy} onClick={async () => { setBusy(true); const r = await testConnectionAction(c.id); setBusy(false); const text = r.ok ? String(r.data ?? 'OK') : r.error; setRes({ ok: r.ok, text }); if (!r.ok) toast(text, false); }}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}Test</button>}
      </div>
    </div>
    {open && (
      <ActionForm action={saveKeysAction} className="mt-4 grid gap-3 sm:ml-[3.25rem] sm:grid-cols-2" onDone={(r) => r.ok && setOpen(false)}>
        {editable.map((k) => (
          <label key={k.name} className="block text-xs text-white/60">
            <span className="font-mono text-xs">{k.name}{k.set === 'saved' && ' · saved'}</span>
            <KeyInput name={k.name} secret={k.secret} className="mt-1.5" placeholder={k.set === 'saved' ? 'Leave empty to keep the saved value' : ''} />
          </label>
        ))}
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn-primary btn-sm">Save</button>
          {saved.length > 0 && <ActionButton className="btn-danger btn-sm" confirm={`Remove the saved ${saved.join(', ')}?`} run={() => forgetKeysAction(saved)}>Remove saved keys</ActionButton>}
        </div>
      </ActionForm>
    )}
    {below}
    </li>
  );
}

export function SyncSocial() {
  return <ActionButton className="btn-ghost" run={syncSocialAction}>Sync now</ActionButton>;
}

export function WeeklyReport() {
  const [text, setText] = useState('');
  return (
    <div className="space-y-3 p-5">
      <ActionButton className="btn-ghost btn-sm" run={weeklyReportAction} onDone={(r) => r.ok && setText((r.data as { report: string }).report)}><Check className="h-3.5 w-3.5" />Generate this week&apos;s report</ActionButton>
      {text && <p dir="auto" className="whitespace-pre-wrap rounded-xl border border-line bg-black/30 p-4 text-sm leading-relaxed text-white/80">{text}</p>}
    </div>
  );
}

export function MetaWizard({ connected, label, through }: { connected: boolean; label?: string; /** Both already work through Metricool, so this is only for an app of your own. */ through?: boolean }) {
  const [open, setOpen] = useState(!connected && !through);
  return (
    <div className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs leading-relaxed text-muted">{connected ? <>Connected: <b className="text-white">{label}</b>. The Page token saved here does not expire.</> : through ? 'Nothing to do here. Only when you want more than the 20 free posts a month, or to publish a video straight from this computer: make a free Meta app of your own and paste three values.' : 'Connect Facebook + Instagram in one paste. Free. Meta developer apps cost nothing, and your own accounts never need app review.'}</p>
        <div className="flex gap-2">
          <button className="btn-ghost btn-sm" onClick={() => setOpen((o) => !o)}>{open ? 'Hide' : connected ? 'Use another account' : 'Show steps'}</button>
          {connected && <ActionButton className="btn-danger btn-sm" confirm="Disconnect Meta?" run={disconnectMetaAction}>Disconnect</ActionButton>}
        </div>
      </div>
      {open && (
        <>
          <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-white/60">
            <li>Open <a className="text-brand-400 underline" target="_blank" rel="noreferrer" href="https://developers.facebook.com/apps/creation/">developers.facebook.com → Create app</a> → use case <b>Other</b> → type <b>Business</b>. Copy <b>App ID</b> and <b>App secret</b> (Settings → Basic).</li>
            <li>Your Instagram must be a <b>Business/Creator</b> account linked to a Facebook <b>Page</b> (Instagram → Settings → Account type, then Page → Linked accounts).</li>
            <li>Open <a className="text-brand-400 underline" target="_blank" rel="noreferrer" href="https://developers.facebook.com/tools/explorer/">Graph API Explorer</a> → pick your app → <b>Generate Access Token</b> → tick: <span className="font-mono text-white/70">pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish, instagram_manage_insights, instagram_manage_messages, instagram_manage_comments, pages_messaging, business_management</span> → approve your Page + Instagram. The three messaging ones are what let Seifo read and answer your Instagram messages.</li>
            <li>Paste the three values below. The CRM swaps it for a long-lived token and finds your Page and Instagram IDs by itself.</li>
          </ol>
          <ActionForm action={connectMetaAction} className="grid gap-3 sm:grid-cols-3" onDone={(r) => r.ok && setOpen(false)}>
            <input name="app_id" className="field" placeholder="App ID" dir="ltr" required autoComplete="off" />
            <KeyInput name="app_secret" placeholder="App secret" required />
            <KeyInput name="token" placeholder="Token from Graph API Explorer" required />
            <button className="btn-primary sm:col-span-3">Connect Facebook + Instagram</button>
          </ActionForm>
          <p className="text-xs text-white/60">The app secret is used once for the token swap and is not stored. Only the encrypted Page token is saved.</p>
        </>
      )}
    </div>
  );
}
