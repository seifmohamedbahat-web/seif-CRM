// Notifications of the browser or phone this page is open in. Used by the settings page and by the strip that offers them.
import { addDeviceAction, pushKeyAction } from '@/actions/notify';

export type DeviceState = 'on' | 'off' | 'blocked' | 'none' | 'iphone';

export async function deviceState(): Promise<DeviceState> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return /iPhone|iPad/.test(navigator.userAgent) ? 'iphone' : 'none';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration();
  return Notification.permission === 'granted' && (await reg?.pushManager.getSubscription()) ? 'on' : 'off';
}

const save = async (sub: PushSubscription) => {
  const r = await addDeviceAction(sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } });
  if (!r.ok) throw new Error(r.error);
};
/** The browser must have allowed notifications before this. */
export async function turnOn() {
  const reg = await navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready);
  const k = await pushKeyAction();
  if (!k.ok) throw new Error(k.error);
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const b64 = String(k.data).replace(/-/g, '+').replace(/_/g, '/');
  await save(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) }));
}
/** The CRM may have lost this device, for example with a new database. Tells it again, once per visit. */
export async function remind() {
  if (sessionStorage.getItem('notify-known')) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (sub) await save(sub);
  sessionStorage.setItem('notify-known', '1');
}

const KEY = 'notify-off';
/** Turned off or refused on this device, so nothing turns it on or asks again. */
export const keptOff = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export const keepOff = (off: boolean) => { try { if (off) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* private window */ } };
