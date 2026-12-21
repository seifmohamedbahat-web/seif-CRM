import { SignJWT, jwtVerify } from 'jose';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { env, isProd } from './env';
import { sql } from './db';
import { loadStoredKeys } from './stored-keys';
import { can, type Level, type Resource, type Role } from './rbac';

export const COOKIE = 'seifo_session';
const MAX_AGE = 60 * 60 * 24 * 7;

export type SessionUser = { id: string; email: string; name: string; role: Role };

const secret = () => {
  const s = env('AUTH_SECRET');
  if (!s && isProd()) throw new Error('AUTH_SECRET is required in production');
  return new TextEncoder().encode(s || 'dev-only-secret-change-me');
};

export const hashPassword = (p: string) => bcrypt.hash(p, 11);
export const checkPassword = (p: string, h: string) => bcrypt.compare(p, h);

export async function startSession(u: SessionUser) {
  const token = await new SignJWT({ role: u.role, name: u.name, email: u.email })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(u.id)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: isProd(), path: '/', maxAge: MAX_AGE });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

/** Verifies the cookie AND re-reads the user, so role changes / disabling take effect immediately. */
export async function getUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    const [row] = await sql`select id, email, name, role, status from users where id = ${payload.sub as string}`;
    if (!row || row.status !== 'active') return null;
    await loadStoredKeys();
    return { id: row.id, email: row.email, name: row.name, role: row.role as Role };
  } catch {
    return null;
  }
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

/** For pages: redirect instead of throwing. */
export async function pageAccess(resource: Resource, level: Level = 'view'): Promise<SessionUser> {
  const u = await requireUser();
  if (!can(u.role, resource, level)) redirect('/dashboard?denied=' + resource);
  return u;
}
