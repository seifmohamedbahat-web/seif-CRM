'use server';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { sql } from '@/lib/db';
import { checkPassword, endSession, getUser, hashPassword, startSession, type SessionUser } from '@/lib/auth';
import { env, isProd } from '@/lib/env';
import { askDevice, DEVICE, deviceAnswer, devicesChecked, firstDevice } from '@/lib/devices';
import { safeEqual } from '@/lib/crypto';
import { logActivity, SYSTEM } from '@/lib/activity';
import type { Role } from '@/lib/rbac';
import { notify } from '@/lib/notify';

const rate = new Map<string, { n: number; t: number }>();
function limited(key: string) {
  const now = Date.now();
  const r = rate.get(key);
  if (!r || now - r.t > 15 * 60_000) { rate.set(key, { n: 1, t: now }); return false; }
  r.n++;
  return r.n > 8;
}

const keepDevice = async (token: string) => { (await cookies()).set(DEVICE, token, { httpOnly: true, sameSite: 'lax', secure: isProd(), path: '/', maxAge: 86_400 * 400 }); };
const agent = async () => (await headers()).get('user-agent') ?? '';
const FOR = 180; // days: the laptop can take a device back at any time

/** Asked again and again by the login page after the right password of the owner, until the laptop has answered. */
export async function deviceAction(): Promise<'ok' | 'waiting' | 'refused' | 'gone'> {
  const is = await deviceAnswer((await cookies()).get(DEVICE)?.value);
  if (typeof is === 'string') return is;
  const [u] = await sql`update users set last_login_at = now() where id = (select id from users where role = 'owner' and status = 'active' order by created_at limit 1) returning id, email, name, role`;
  if (!u) return 'gone';
  await startSession(u as unknown as SessionUser, { device: is.id, days: FOR });
  return 'ok';
}

export async function loginAction(_: unknown, fd: FormData): Promise<{ error?: string; wait?: boolean; values?: Record<string, string> }> {
  const email = String(fd.get('email') ?? '').trim().toLowerCase();
  const password = String(fd.get('password') ?? '');
  const next = String(fd.get('next') ?? '/dashboard');
  const values = { email };
  if (limited(email)) return { error: 'Too many attempts. Try again in 15 minutes.', values };
  const [u] = await sql`select id, email, name, role, status, password_hash from users where email = ${email}`;
  if (u?.status === 'pending' && u.password_hash && (await checkPassword(password, u.password_hash))) return { error: 'Your account is waiting for the owner to approve it.', values };
  if (!u || u.status !== 'active' || !u.password_hash || !(await checkPassword(password, u.password_hash))) return { error: 'Wrong email or password.', values };
  const who: SessionUser = { id: u.id, email: u.email, name: u.name, role: u.role as Role };
  if (who.role === 'owner' && devicesChecked()) {
    const d = await askDevice((await cookies()).get(DEVICE)?.value, await agent());
    await keepDevice(d.token);
    if (d.status === 'refused') return { error: 'Your laptop refused this device. You can change that on the laptop, in Team and roles.', values };
    if (d.status === 'waiting') return { wait: true };
    await startSession(who, { device: d.id, days: FOR });
  } else await startSession(who);
  await sql`update users set last_login_at = now() where id = ${u.id}`;
  await logActivity({ type: 'user', name: u.name || u.email }, 'logged in', 'user', u.id);
  redirect(next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard');
}

export async function logoutAction() {
  await endSession();
  redirect('/login');
}

/** First-run: create the owner. Only works while there are zero users. */
export async function setupAction(_: unknown, fd: FormData): Promise<{ error?: string; values?: Record<string, string> }> {
  const [{ n }] = await sql`select count(*)::int n from users`;
  if (n > 0) return { error: 'Setup already completed.' };
  const need = env('SETUP_TOKEN');
  if (need && !safeEqual(String(fd.get('token') ?? ''), need)) return { error: 'Wrong setup token.' };
  const email = String(fd.get('email') ?? '').trim().toLowerCase();
  const name = String(fd.get('name') ?? '').trim() || 'Owner';
  const password = String(fd.get('password') ?? '');
  const values = { email, name };
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: 'Enter a valid email.', values };
  if (password.length < 10) return { error: 'Password must be at least 10 characters.', values };
  const [u] = await sql`insert into users (email, name, password_hash, role) values (${email}, ${name}, ${await hashPassword(password)}, 'owner') returning id`;
  await logActivity(SYSTEM, 'owner account created', 'user', u.id);
  const first = devicesChecked() ? await firstDevice(await agent()) : null;
  if (first) await keepDevice(first.token);
  await startSession({ id: u.id, email, name, role: 'owner' }, { device: first?.id, days: FOR });
  redirect('/dashboard');
}

/** Anyone can ask for an account. It opens nothing until the owner approves it in Team and roles. */
export async function signupAction(_: unknown, fd: FormData): Promise<{ error?: string; done?: string; values?: Record<string, string> }> {
  const email = String(fd.get('email') ?? '').trim().toLowerCase();
  const name = String(fd.get('name') ?? '').trim().slice(0, 80);
  const password = String(fd.get('password') ?? '');
  const values = { email, name };
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 200) return { error: 'Enter a valid email.', values };
  if (password.length < 10) return { error: 'Password must be at least 10 characters.', values };
  const [{ waiting }] = await sql`select count(*)::int waiting from users where status = 'pending'`;
  if (limited('signup') || waiting >= 20) return { error: 'Too many requests right now. Try again later or ask the owner for an invite.', values };
  // The answer is the same when the email is already known, so nobody can use this form to find out who has an account.
  const [u] = await sql`insert into users (email, name, password_hash, role, status) values (${email}, ${name || email}, ${await hashPassword(password)}, 'sales', 'pending') on conflict (email) do nothing returning id`;
  if (u) {
    await logActivity(SYSTEM, `${email} asked for an account`, 'user', u.id);
    await notify({ kind: 'access', title: `${name || email} is asking for access`, body: `${email}\nThey cannot open anything until you approve them.`, href: '/settings/team' });
  }
  return { done: 'Request sent. You can log in as soon as the owner approves your account.' };
}

export async function acceptInviteAction(_: unknown, fd: FormData): Promise<{ error?: string; values?: Record<string, string> }> {
  const token = String(fd.get('token') ?? '');
  const password = String(fd.get('password') ?? '');
  const name = String(fd.get('name') ?? '').trim();
  if (password.length < 10) return { error: 'Password must be at least 10 characters.' };
  const [u] = await sql`select id, email, role from users where invite_token = ${token} and status = 'invited' and invite_expires > now()`;
  if (!u) return { error: 'This invite is invalid or expired. Ask the owner for a new one.' };
  await sql`update users set password_hash = ${await hashPassword(password)}, name = coalesce(nullif(${name}, ''), name), status = 'active', invite_token = null, invite_expires = null where id = ${u.id}`;
  await startSession({ id: u.id, email: u.email, name: name || u.email, role: u.role as Role });
  await logActivity({ type: 'user', name: u.email }, 'accepted invite', 'user', u.id);
  redirect('/dashboard');
}

export async function currentUser() {
  return getUser();
}
