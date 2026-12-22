import { SignJWT, jwtVerify } from 'jose';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { env, isProd } from './env';
import { look } from './db';
import { loadStoredKeys } from './stored-keys';
import { devicesChecked } from './devices';
import { OPENS } from './menu';
import { can, type Level, type Resource, type Role } from './rbac';

export const COOKIE = 'seifo_session';

export type SessionUser = { id: string; email: string; name: string; role: Role };

const secret = () => {
  const s = env('AUTH_SECRET');
  if (!s && isProd()) throw new Error('AUTH_SECRET is required in production');
  return new TextEncoder().encode(s || 'dev-only-secret-change-me');
};

export const hashPassword = (p: string) => bcrypt.hash(p, 11);
export const checkPassword = (p: string, h: string) => bcrypt.compare(p, h);

type SessionOptions = { days?: number; /** The phone or computer of the owner that the laptop let in, see devices.ts. */ device?: string };
export async function sessionCookie(u: SessionUser, o: SessionOptions = {}) {
  const maxAge = 86_400 * (o.days ?? 7);
  const value = await new SignJWT({ role: u.role, name: u.name, email: u.email, ...(o.device && { dev: o.device }) })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(u.id)
    .setIssuedAt()
    .setExpirationTime(`${maxAge}s`)
    .sign(secret());
  return { name: COOKIE, value, httpOnly: true, sameSite: 'lax' as const, secure: isProd(), path: '/', maxAge };
}
export async function startSession(u: SessionUser, o: SessionOptions = {}) {
  (await cookies()).set(await sessionCookie(u, o));
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

/** Verifies the token AND re-reads the user and the device, so a changed role, a disabled person or a device that was taken back is out immediately. */
export async function userOf(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, secret()), device = typeof payload.dev === 'string' ? payload.dev : null;
    const [row] = await look`select id, email, name, role, status, exists (select 1 from owner_devices where id = ${device}::uuid and status = 'allowed') let_in from users where id = ${payload.sub as string}`;
    if (!row || row.status !== 'active') return null;
    if (row.role === 'owner' && !row.let_in && devicesChecked()) return null;
    await loadStoredKeys();
    return { id: row.id, email: row.email, name: row.name, role: row.role as Role };
  } catch {
    return null;
  }
}

export async function getUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? userOf(token) : null;
}

export async function requireUser(): Promise<SessionUser> {
  const u = await getUser();
  if (!u) redirect('/login');
  return u;
}

/** Use at the top of every page / server action / API route. */
export async function requireAccess(resource: Resource, level: Level = 'view'): Promise<SessionUser> {
  const u = await requireUser();
  if (!can(u.role, resource, level)) throw new Error(`Forbidden: ${u.role} cannot ${level} ${resource}`);
  return u;
}

/** For pages: the rule of the page is in menu.ts, and whoever may not open it lands on the Dashboard. */
export async function openPage(path: keyof typeof OPENS): Promise<SessionUser> {
  const u = await requireUser();
  if (!OPENS[path](u.role)) redirect('/dashboard?denied=1');
  return u;
}
