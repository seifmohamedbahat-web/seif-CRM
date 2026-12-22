'use client';
import { useEffect, useState } from 'react';
import { removeDeviceAction, testEmailAction, testNotificationAction } from '@/actions/notify';
import { saveSettingsAction } from '@/actions/admin';
import type { Settings } from '@/lib/settings';
import { deviceState, keepOff, keptOff, remind, turnOn, type DeviceState } from '@/lib/push-client';
import { ActionButton } from './action';
import { Field } from './ui';
import { useToast } from './toast';

const KINDS: [keyof Settings['notify']['email'], string][] = [
  ['access', 'Someone asks for access'], ['lead', 'A new lead is added'], ['client', 'A new client is added'],
  ['agent', 'An agent finishes a task, or fails'], ['reply', 'A lead replies'], ['payment', 'A client says they paid'],
  ['meeting', 'Somebody books or moves a consultation'],
];

/** Turns notifications on or off for the phone or browser this page is open in. */
export function DeviceToggle() {
  const [state, setState] = useState<DeviceState | 'loading'>('loading');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { void deviceState().then(setState); }, []);
  const turn = async () => {
    setBusy(true);
    try {
      if (state === 'on') {
        const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
        if (sub) { await removeDeviceAction(sub.endpoint); await sub.unsubscribe(); }
        keepOff(true); setState('off'); toast('Notifications are off for this device'); return;
      }
      if ((await Notification.requestPermission()) !== 'granted') { setState(await deviceState()); return; }
      await turnOn();
      keepOff(false); setState('on'); toast('Notifications are on for this device');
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

/** On every page: turns notifications on by itself where this device already allows them, and offers them where it was never asked. */
export function NotifyStrip() {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => {
    void (async () => {
      if (keptOff()) return;
      const s = await deviceState();
      if (s === 'on') await remind();
      else if (s === 'off') { if (Notification.permission === 'granted') await turnOn(); else setAsk(true); }
    })().catch(() => {});
  }, []);
  if (!ask) return null;
  const yes = async () => {
    setBusy(true);
    try {
      if ((await Notification.requestPermission()) === 'granted') { await turnOn(); toast('Notifications are on for this device'); }
      setAsk(false);
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not turn on notifications', false); } finally { setBusy(false); }
  };
  return (
    <div className="card mb-5 flex flex-wrap items-center justify-between gap-3 px-5 py-4">
      <p className="min-w-0 text-sm">Get notified on this device<span className="mt-0.5 block text-xs text-muted">New leads and clients, access requests, payments and finished agent work. Your browser asks you to allow it.</span></p>
      <div className="flex gap-2"><button className="btn-ghost btn-sm" onClick={() => { keepOff(true); setAsk(false); }}>Not now</button><button className="btn-primary btn-sm" disabled={busy} onClick={yes}>Turn on</button></div>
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
