'use server';
import { revalidatePath } from 'next/cache';
import { sql } from '@/lib/db';
import { requireAccess } from '@/lib/auth';
import { addDevice, email, notify, noteSender, ownerEmail, pushKey } from '@/lib/notify';
import { safe } from './safe';

export async function readNotificationsAction(id?: string) {
  return safe(async () => {
    await requireAccess('team', 'full');
    await sql`update notifications set read_at = now() where read_at is null ${id ? sql`and id = ${id}` : sql``}`;
    revalidatePath('/dashboard');
  });
}
export async function pushKeyAction() {
  return safe(async () => { await requireAccess('team', 'full'); return pushKey(); });
}
export async function addDeviceAction(sub: { endpoint?: string; keys?: { p256dh?: string; auth?: string } }) {
  return safe(async () => { const u = await requireAccess('team', 'full'); await addDevice(u.id, sub ?? {}); revalidatePath('/settings/notifications'); }, 'Notifications are on for this device');
}
export async function removeDeviceAction(endpoint: string) {
  return safe(async () => { const u = await requireAccess('team', 'full'); await sql`delete from push_devices where endpoint = ${endpoint} and user_id = ${u.id}`; revalidatePath('/settings/notifications'); }, 'Notifications are off for this device');
}
export async function testNotificationAction() {
  return safe(async () => { await requireAccess('team', 'full'); await notify({ kind: 'agent', title: 'Test notification', body: 'If you see this on your phone or in the corner of your screen, notifications work.', href: '/settings/notifications' }); }, 'Sent');
}
/** Pressed by the owner: sends one real email to the owner's own address. */
export async function testEmailAction() {
  return safe(async () => {
    await requireAccess('team', 'full');
    if (!(await noteSender())) throw new Error('Nothing can send email yet. Connect Google, or add a Resend key in Connections.');
    await email({ title: 'Seifo CRM: test email', body: 'Email notifications work.' });
    return ownerEmail();
  }, 'Email sent. Check your inbox');
}
