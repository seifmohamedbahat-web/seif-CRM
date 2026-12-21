'use client';
import { useEffect, useState } from 'react';
import { addDeviceAction, pushKeyAction, removeDeviceAction, testEmailAction, testNotificationAction } from '@/actions/notify';
import { saveSettingsAction } from '@/actions/admin';
import type { Settings } from '@/lib/settings';
import { ActionButton } from './action';
import { Field } from './ui';
import { useToast } from './toast';

const KINDS: [keyof Settings['notify']['email'], string][] = [
  ['access', 'Someone asks for access'], ['lead', 'A new lead is added'], ['client', 'A new client is added'],
  ['agent', 'An agent finishes a task, or fails'], ['reply', 'A lead replies'], ['payment', 'A client says they paid'],
];

/** Turns notifications on or off for the phone or browser this page is open in. */
export function DeviceToggle() {
  const [state, setState] = useState<'loading' | 'on' | 'off' | 'blocked' | 'none' | 'iphone'>('loading');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => {
    void (async () => {
      const ios = /iPhone|iPad/.test(navigator.userAgent);
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) { setState(ios ? 'iphone' : 'none'); return; }
      if (Notification.permission === 'denied') { setState('blocked'); return; }
      const reg = await navigator.serviceWorker.getRegistration();
      setState((await reg?.pushManager.getSubscription()) ? 'on' : 'off');
    })();
  }, []);
  const turn = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready);
      const old = await reg.pushManager.getSubscription();
      if (state === 'on') { if (old) { await removeDeviceAction(old.endpoint); await old.unsubscribe(); } setState('off'); toast('Notifications are off for this device'); return; }
      if ((await Notification.requestPermission()) !== 'granted') { setState(Notification.permission === 'denied' ? 'blocked' : 'off'); return; }
      const k = await pushKeyAction();
      if (!k.ok) throw new Error(k.error);
      await old?.unsubscribe();
      const b64 = String(k.data).replace(/-/g, '+').replace(/_/g, '/');
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) });
      const r = await addDeviceAction(sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } });
      if (!r.ok) throw new Error(r.error);
      setState('on'); toast(r.message ?? 'On');
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not turn on notifications', false); } finally { setBusy(false); }
  };
  if (state === 'loading') return <p className="text-sm text-white/55">Checking this device…</p>;
  if (state === 'iphone') return <p className="text-sm text-white/70">On iPhone, first install the app: in Safari press Share, then Add to Home Screen. Open it from the new icon and come back to this page.</p>;
  if (state === 'none') return <p className="text-sm text-white/70">This browser cannot show notifications. Use Chrome, Edge or the installed app.</p>;
  if (state === 'blocked') return <p className="text-sm text-amber-200">Notifications are blocked for this site. Allow them from the icon next to the address, then reload.</p>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className={state === 'on' ? 'btn-ghost' : 'btn-primary'} disabled={busy} onClick={turn}>{state === 'on' ? 'Turn off on this device' : 'Turn on for this device'}</button>
      {state === 'on' && <ActionButton className="btn-ghost" run={testNotificationAction}>Send a test</ActionButton>}
    </div>
  );
}

export function NotifyForm({ value, fallback }: { value: Settings['notify']; fallback: string }) {
  const [v, setV] = useState(value);
  return (
    <div className="space-y-5 p-5">
      <Field label="Send emails to" hint={`Empty = ${fallback}`}><input type="email" dir="ltr" className="field" value={v.to} onChange={(e) => setV({ ...v, to: e.target.value.trim() })} placeholder={fallback} /></Field>
      <fieldset className="space-y-2.5">
        <legend className="mb-2 text-xs font-medium text-white/60">Email me when</legend>
        {KINDS.map(([k, label]) => (
          <label key={k} className="flex items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-blue-500" checked={v.email[k]} onChange={(e) => setV({ ...v, email: { ...v.email, [k]: e.target.checked } })} />{label}</label>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <ActionButton className="btn-primary" run={() => saveSettingsAction('notify', v)}>Save</ActionButton>
        <ActionButton className="btn-ghost" run={testEmailAction}>Send me a test email</ActionButton>
      </div>
    </div>
  );
}
