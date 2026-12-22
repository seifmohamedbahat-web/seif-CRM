// The people who work in the CRM: adding them with a link, their role, and switching them off.
import { sql } from './db';
import { logActivity, userActor } from './activity';
import type { SessionUser } from './auth';
import { randomToken } from './crypto';
import { publicUrl } from './local';
import { can, ROLE_LABEL, rolesToGive, type Role } from './rbac';

/** Nobody changes the owner, and only the owner decides about a partner. */
async function target(me: SessionUser, id: string) {
  if (!can(me.role, 'team', 'full')) throw new Error('Your role cannot change people');
  const [u] = await sql`select id, email, role, status from users where id = ${id}`;
  if (!u) throw new Error('This person is not in the list any more');
  if (u.id === me.id) throw new Error('You cannot change yourself');
  if (u.role === 'owner') throw new Error('Nobody can change the owner');
  if (u.role === 'partner' && me.role !== 'owner') throw new Error('Only the owner can change a partner');
  return u as { id: string; email: string; role: Role; status: string };
}
function givable(me: SessionUser, role: Role) {
  if (rolesToGive(me.role).includes(role)) return;
  throw new Error(role === 'partner' ? 'Only the owner can add a partner' : 'Choose a role from the list');
}

/** The link has the online address: the person opens it on another computer or a phone. */
export async function invite(me: SessionUser, address: string, role: Role): Promise<{ link: string }> {
  const email = address.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email');
  givable(me, role);
  const [exists] = await sql`select id, status from users where email = ${email}`;
  if (exists?.status === 'active') throw new Error('That person already has an account');
  if (exists) await target(me, exists.id);
  const token = randomToken(24);
  if (exists) await sql`update users set role = ${role}, invite_token = ${token}, invite_expires = now() + interval '7 days', status = 'invited' where id = ${exists.id}`;
  else await sql`insert into users (email, role, status, invite_token, invite_expires) values (${email}, ${role}, 'invited', ${token}, now() + interval '7 days')`;
  await logActivity(userActor(me), `added ${email} as ${ROLE_LABEL[role]}`, 'user');
  return { link: `${publicUrl()}/accept-invite/${token}` };
}
export async function changeRole(me: SessionUser, id: string, role: Role) {
  const u = await target(me, id);
  givable(me, role);
  await sql`update users set role = ${role} where id = ${id}`;
  await logActivity(userActor(me), `made ${u.email} ${ROLE_LABEL[role]}`, 'user', id);
}
export async function setPerson(me: SessionUser, id: string, status: 'active' | 'disabled') {
  const u = await target(me, id);
  if (!['active', 'disabled'].includes(status)) throw new Error('Unknown status');
  await sql`update users set status = ${status} where id = ${id} and password_hash is not null`;
  await logActivity(userActor(me), `${status === 'disabled' ? 'disabled' : 'let in'} ${u.email}`, 'user', id);
}
