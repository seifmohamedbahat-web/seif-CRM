// One place that tells the owner something happened: the bell in the CRM, an email, and every phone or browser that allowed notifications.
import { sql } from './db';
import { decrypt, encrypt } from './crypto';
import { getSettings } from './settings';
import { selfProvider, sendMail } from './integrations/email';
import { googleStatus, sendGmail } from './integrations/google';
import { linksArePublic, publicUrl } from './local';
import { later } from './later';
import { errMsg } from './util';
import { can, type Role } from './rbac';

export const NOTE_KINDS = ['access', 'lead', 'client', 'agent', 'reply', 'payment', 'meeting'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export type Note = { id: string; kind: NoteKind; title: string; body: string | null; href: string | null; read_at: string | null; created_at: string };

type New = { kind: NoteKind; title: string; body?: string; href?: string; /** Only for the owner, never for a partner. */ personal?: boolean; /** The bell and the phone only. For news that came by email in the first place. */ noEmail?: boolean };
/** Never throws: a notification that fails must not undo the work it is about. */
export async function notify(n: New) {
  try {
    const title = n.title.replace(/\s+/g, ' ').trim().slice(0, 160), body = n.body?.trim().slice(0, 600) || null;
    const [r] = await sql`insert into notifications (kind, title, body, href, personal) values (${n.kind}, ${title}, ${body}, ${n.href ?? null}, ${!!n.personal}) returning id`;
    await later(() => deliver(r.id, { ...n, title, body: body ?? undefined }));
  } catch (e) { console.error('notification not saved:', errMsg(e)); }
}

async function deliver(id: string, n: New) {
  const s = await getSettings();
  await Promise.all([
    s.notify.push ? push(n).catch((e) => console.error('push failed:', errMsg(e))) : null,
    s.notify.email[n.kind] && !n.noEmail ? email(n).then((sent) => (sent ? sql`update notifications set emailed_at = now() where id = ${id}` : null)).catch((e) => console.error('notification email failed:', errMsg(e))) : null,
  ]);
}

/** What the bell shows this person. */
export async function bellFor(u: { id: string; role: Role }) {
  const mine = sql`(${can(u.role, 'personal')} or not personal)`, seen = sql`(read_at is not null or ${u.id}::uuid = any(read_by))`;
  const items = (await sql`select id, kind, title, body, href, case when ${seen} then coalesce(read_at, created_at) end read_at, created_at from notifications where ${mine} order by created_at desc limit 30`) as unknown as Note[];
  const [{ unread }] = await sql`select count(*)::int unread from notifications where ${mine} and not ${seen}`;
  return { items, unread: unread as number };
}
export async function markRead(u: { id: string }, id?: string) {
  await sql`update notifications set read_by = array_append(read_by, ${u.id}::uuid) where read_at is null and not (${u.id}::uuid = any(read_by)) ${id ? sql`and id = ${id}` : sql``}`;
}

/** Where notification emails go: the address in Settings, or the owner's sign-in email. */
export async function ownerEmail(): Promise<string | null> {
  const s = await getSettings();
  if (s.notify.to) return s.notify.to;
  const [o] = await sql`select email from users where role = 'owner' and status = 'active' order by created_at limit 1`;
  return o?.email ?? null;
}
/** 'resend' | 'smtp' | 'gmail', or null when nothing can send yet. */
export const noteSender = async () => selfProvider() ?? ((await googleStatus()).connected ? 'gmail' as const : null);

export async function email(n: { title: string; body?: string; href?: string }): Promise<boolean> {
  const [via, to] = [await noteSender(), await ownerEmail()];
  if (!via || !to) return false;
  const open = n.href ? (linksArePublic() ? `\n\n${publicUrl()}${n.href}` : '\n\nOpen Seifo CRM on your computer to see it.') : '';
  const mail = { to, subject: n.title, text: `${n.body ?? n.title}${open}` };
  if (via === 'gmail') await sendGmail(mail); else await sendMail(mail);
  return true;
}

// ───── Phone and browser notifications (Web Push) ─────
type Vapid = { publicKey: string; privateKey: string };
/** The key pair is made once and kept encrypted, so there is nothing to set up. */
async function vapid(): Promise<Vapid> {
  const read = async () => (await sql`select secret, meta from integrations where provider = 'webpush'`)[0];
  let r = await read();
  if (!r?.secret) {
    const k = (await import('web-push')).generateVAPIDKeys();
    await sql`insert into integrations (provider, secret, meta, status) values ('webpush', ${encrypt(k.privateKey)}, ${sql.json({ publicKey: k.publicKey })}, 'connected') on conflict (provider) do nothing`;
    r = await read();
  }
  return { publicKey: (r.meta as { publicKey: string }).publicKey, privateKey: decrypt(r.secret) };
}
export const pushKey = async () => (await vapid()).publicKey;

export async function addDevice(userId: string, sub: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }) {
  const { endpoint, keys } = sub;
  if (typeof endpoint !== 'string' || !/^https:\/\/([\w-]+\.)*(googleapis\.com|push\.apple\.com|notify\.windows\.com|push\.services\.mozilla\.com)\//.test(endpoint) || endpoint.length > 1500 || typeof keys?.p256dh !== 'string' || typeof keys.auth !== 'string') throw new Error('This browser gave an unusable notification address');
  await sql`insert into push_devices (user_id, endpoint, keys) values (${userId}, ${endpoint}, ${sql.json({ p256dh: keys.p256dh, auth: keys.auth })})
    on conflict (endpoint) do update set user_id = excluded.user_id, keys = excluded.keys`;
}

async function push(n: Omit<New, 'kind'>) {
  // Only the owner and partners: these messages name leads, clients and people asking for access.
  const devices = await sql`select d.id, d.endpoint, d.keys from push_devices d join users u on u.id = d.user_id where u.role = any(${n.personal ? ['owner'] : ['owner', 'partner']}) and u.status = 'active'`;
  if (!devices.length) return;
  const k = await vapid();
  const webpush = await import('web-push');
  const contact = `mailto:${(await ownerEmail()) ?? 'owner@example.com'}`;
  await Promise.all(devices.map(async (d) => {
    try {
      const send = () => webpush.sendNotification({ endpoint: d.endpoint, keys: d.keys as { p256dh: string; auth: string } }, JSON.stringify({ title: n.title, body: n.body ?? '', href: n.href ?? '/dashboard' }), { vapidDetails: { subject: contact, ...k }, TTL: 86400, timeout: 15_000 });
      // No status code means the connection dropped before an answer; one more try is enough for a brief network fault.
      await send().catch((e) => { if ((e as { statusCode?: number }).statusCode) throw e; return send(); });
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await sql`delete from push_devices where id = ${d.id}`; // the browser dropped this address
      else console.error('push failed:', code ?? errMsg(e));
    }
  }));
}
