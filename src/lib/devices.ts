// This laptop is the only admin. A phone or another computer that signs in as the owner waits until the laptop lets it in, and the laptop can take that back.
// People who were added use their own accounts, so none of this is about them.
import { createHash } from 'node:crypto';
import { look, sql } from './db';
import { randomToken } from './crypto';
import { env } from './env';
import { isLocal } from './local';
import { notify } from './notify';

export const DEVICE = 'seifo_device';
export type Device = { id: string; name: string; status: 'waiting' | 'allowed' | 'refused'; asked_at: Date | null; last_seen_at: Date | null };
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** OWNER_DEVICES=any in the settings of the online copy is the way back in when the laptop is lost. */
export const devicesChecked = () => !isLocal() && env('OWNER_DEVICES') !== 'any';

/** What its owner would call it: "iPhone, Safari". */
export function deviceName(agent: string): string {
  const is = (l: [RegExp, string][]) => l.find(([r]) => r.test(agent))?.[1];
  const what = is([[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android.*Mobile/, 'Android phone'], [/Android/, 'Android tablet'], [/Windows/, 'Windows computer'], [/Macintosh/, 'Mac'], [/Linux|CrOS/, 'Linux computer']]);
  const browser = is([[/Edg/, 'Edge'], [/SamsungBrowser/, 'Samsung Internet'], [/OPR\//, 'Opera'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]);
  return what ? [what, browser].filter(Boolean).join(', ') : 'Unknown device';
}

/** Only after the right password. `token` is what this browser kept from the last time. */
export async function askDevice(token: string | undefined, agent: string): Promise<{ token: string; id: string; status: Device['status'] }> {
  const [known] = token ? await sql`update owner_devices d set asked_at = now() from (select id, asked_at from owner_devices where token = ${hash(token)}) old where d.id = old.id returning d.id, d.status, d.name, coalesce(old.asked_at < now() - interval '5 minutes', true) again` : [];
  const fresh = known ? token! : randomToken(32);
  const [d] = known ? [known] : await sql`insert into owner_devices (token, name, asked_at) values (${hash(fresh)}, ${deviceName(agent)}, now()) returning id, status, name, true again`;
  if (d.status === 'allowed') await sql`update owner_devices set asked_at = null, last_seen_at = now() where id = ${d.id}`;
  if (d.status === 'waiting' && d.again) await notify({ kind: 'access', personal: true, title: `${d.name} wants to open your CRM as you`, body: 'Somebody typed your password there. If it is you, press Allow in Team and roles, on your laptop.', href: '/settings/team' });
  return { token: fresh, id: d.id, status: d.status };
}

/** The device on which the owner's account was made: there is nobody to ask yet. */
export async function firstDevice(agent: string): Promise<{ token: string; id: string }> {
  const token = randomToken(32), [d] = await sql`insert into owner_devices (token, name, status, last_seen_at) values (${hash(token)}, ${deviceName(agent)}, 'allowed', now()) returning id`;
  return { token, id: d.id };
}
/** Who waits for an answer right now. The laptop shows it on whatever page is open. */
export const asking = async () => (await sql`select id, name from owner_devices where status = 'waiting' and asked_at > now() - interval '15 minutes' order by asked_at`) as unknown as { id: string; name: string }[];

/** What the laptop said. It counts for a quarter of an hour after the password, and once. */
export async function deviceAnswer(token: string | undefined): Promise<'waiting' | 'refused' | 'gone' | { id: string }> {
  const [d] = token ? await sql`select id, status from owner_devices where token = ${hash(token)} and asked_at > now() - interval '15 minutes'` : [];
  if (!d) return 'gone';
  if (d.status !== 'allowed') return d.status;
  await sql`update owner_devices set asked_at = null, last_seen_at = now() where id = ${d.id}`;
  return { id: d.id };
}

export async function decideDevice(id: string, yes: boolean) {
  if (!isLocal()) throw new Error('Only your laptop can decide this');
  const [d] = await sql`update owner_devices set status = ${yes ? 'allowed' : 'refused'} where id = ${id} returning name`;
  if (!d) throw new Error('This device is not in the list any more');
  return d.name as string;
}
/** It has to ask again from the start. */
export async function forgetDevice(id: string) {
  if (!isLocal()) throw new Error('Only your laptop can decide this');
  await sql`delete from owner_devices where id = ${id}`;
}
export const devices = async () => (await look`select id, name, status, asked_at, last_seen_at from owner_devices order by status = 'waiting' desc, created_at desc limit 30`) as unknown as Device[];
