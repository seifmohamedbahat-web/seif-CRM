'use server';
import * as bland from '@/lib/integrations/bland';
import { callNow } from '@/lib/phone-calls';
import { revalidatePath } from 'next/cache';
import { sql } from '@/lib/db';
import { checkPassword, hashPassword, requireAccess, requireUser } from '@/lib/auth';
import { logActivity, userActor } from '@/lib/activity';
import type { Role } from '@/lib/rbac';
import { changeRole, invite, setPerson } from '@/lib/people';
import { decideDevice, forgetDevice } from '@/lib/devices';
import { appUrl, env, has, signedIn, storedKeys } from '@/lib/env';
import { getSettings, saveSetting, type Settings } from '@/lib/settings';
import { safe } from './safe';
import { aiNote, chat, wakeAll } from '@/lib/llm';
import { jfetch } from '@/lib/integrations/http';
import { listVoices } from '@/lib/integrations/elevenlabs';
import { transactions } from '@/lib/integrations/shopify';
import { loadStoredKeys } from '@/lib/stored-keys';
import { forgetKeys, isStorable, isStored, storeKeys } from '@/lib/stored-keys';
import * as apify from '@/lib/integrations/apify';
import * as apollo from '@/lib/integrations/apollo';
import { findVercel, githubLogin } from '@/lib/computer-login';
import { syncWallets } from '@/lib/money-in';
import { syncCal } from '@/lib/consultations';
import { askApp, setAlways } from '@/lib/app-window';
import { setStart } from '@/lib/autostart';
import { fathomCheck } from '@/lib/meeting-notes';
import * as gh from '@/lib/integrations/github';
import * as vercel from '@/lib/integrations/vercel';
import * as meta from '@/lib/integrations/meta';
import { listProjects } from '@/lib/integrations/supabase';
import { readKeys } from '@/lib/key-kinds';
import { domainNames, isDomain, listDomains } from '@/lib/integrations/namecheap';
import { selfProvider } from '@/lib/integrations/email';
import { fmtDate, plainError } from '@/lib/util';
import * as metricool from '@/lib/integrations/metricool';
import { isService, SERVICES, signinToken, signOut } from '@/lib/integrations/signin';
import { googleCheck, googleStatus, readGoogleFile } from '@/lib/integrations/google';
import { checkCrmAddress, isLocal } from '@/lib/local';
import { linkedinStatus } from '@/lib/integrations/linkedin';
import * as impact from '@/lib/integrations/impact';
import { tiktokStats, tiktokStatus } from '@/lib/integrations/tiktok';
import * as tomba from '@/lib/integrations/tomba';
import { connectorRows, OWN_SIGNIN } from '@/lib/connectors';
import { confirmLabel, runTool } from '@/lib/agents/tools';

const rv = (...p: string[]) => p.forEach((x) => revalidatePath(x));

// ───── Team ─────
export async function inviteAction(fd: FormData) {
  return safe(async () => {
    const r = await invite(await requireAccess('team', 'full'), String(fd.get('email') ?? ''), String(fd.get('role')) as Role);
    rv('/settings/team');
    return r;
  }, 'Added. Copy the link and send it');
}
export async function changeRoleAction(id: string, role: Role) {
  return safe(async () => { await changeRole(await requireAccess('team', 'full'), id, role); rv('/settings/team'); });
}
export async function setUserStatusAction(id: string, status: 'active' | 'disabled') {
  return safe(async () => { await setPerson(await requireAccess('team', 'full'), id, status); rv('/settings/team'); });
}
/** The laptop answers a phone or computer that wants to open the CRM as the owner. */
export async function decideDeviceAction(id: string, yes: boolean) {
  return safe(async () => {
    const me = await requireAccess('personal', 'full'), name = await decideDevice(id, yes);
    await logActivity(userActor(me), `${yes ? 'let in' : 'refused'} ${name}`, 'device', id);
    rv('/settings/team');
  }, yes ? 'It can open your CRM now' : 'It stays outside');
}
export async function forgetDeviceAction(id: string) {
  return safe(async () => { await requireAccess('personal', 'full'); await forgetDevice(id); rv('/settings/team'); }, 'Removed');
}

/** Removes a request for an account. Only rows that were never approved. */
export async function declineUserAction(id: string) {
  return safe(async () => {
    const me = await requireAccess('team', 'full');
    const [u] = await sql`delete from users where id = ${id} and status = 'pending' returning email`;
    if (!u) throw new Error('That request is already handled');
    await logActivity(userActor(me), `declined the account of ${u.email}`, 'user');
    rv('/settings/team');
  }, 'Request removed');
}

export async function assignLeadAction(leadId: string, userId: string | null) {
  return safe(async () => { const me = await requireAccess('team', 'full'); await sql`update companies set assigned_to = ${userId} where id = ${leadId}`; await logActivity(userActor(me), 'assigned lead', 'company', leadId); rv('/leads', `/leads/${leadId}`); });
}

export async function changePasswordAction(fd: FormData) {
  return safe(async () => {
    const me = await requireUser();
    const cur = String(fd.get('current') ?? '');
    const next = String(fd.get('next') ?? '');
    const [u] = await sql`select password_hash from users where id = ${me.id}`;
    if (!u?.password_hash || !(await checkPassword(cur, u.password_hash))) throw new Error('Current password is wrong');
    if (next.length < 10) throw new Error('New password must be at least 10 characters');
    await sql`update users set password_hash = ${await hashPassword(next)} where id = ${me.id}`;
    await logActivity(userActor(me), 'changed password', 'user', me.id);
  }, 'Password changed');
}

// ───── Settings ─────
export async function saveSettingsAction<K extends keyof Settings>(key: K, value: Settings[K]) {
  return safe(async () => {
    const me = key === 'computer' ? await requireAccess('personal', 'full') : await requireAccess('team', 'full');
    await saveSetting(key, value);
    await logActivity(userActor(me), `saved ${key} settings`, 'settings');
    rv('/settings/site', '/settings/ai', '/settings/notifications', '/agents', '/outreach', '/dashboard');
  }, 'Saved');
}

/** Seifo listens while the CRM is closed, and after the laptop was off. Only on the owner's own laptop. */
export async function alwaysListenAction(on: boolean) {
  return safe(async () => { await requireAccess('personal', 'full'); setStart(on); setAlways(on); if (on) await askApp('bar on'); rv('/settings/ai'); return on ? 'Seifo is always there now' : 'Seifo listens only while the CRM is open'; }, 'Saved');
}

/** A real call to the owner's own phone. It costs money, so only the owner, by hand. */
export async function callNowAction() { return safe(async () => { await requireAccess('personal', 'full'); const r = await callNow(); rv('/settings/notifications'); return `Calling ${r.calling}`; }, 'Calling'); }

// ───── Connectors ─────
/** Saves keys pasted in a Connectors row (owner only). */
export async function saveKeysAction(fd: FormData) {
  return safe(async () => {
    const me = await requireAccess('team', 'full');
    const values: Record<string, string> = {};
    for (const [k, v] of fd.entries()) if (isStorable(k) && typeof v === 'string' && v.trim()) values[k] = v.trim();
    if (!Object.keys(values).length) throw new Error('Paste at least one value');
    if (values.PUBLIC_URL && !/^https:\/\/[^\s/]+\/?$/.test(values.PUBLIC_URL)) throw new Error('Paste the address like https://crm.example.com');
    if (values.PUBLIC_URL) await checkCrmAddress(values.PUBLIC_URL);
    if (values.NAMECHEAP_DOMAINS) {
      const names = domainNames(values.NAMECHEAP_DOMAINS), wrong = names.find((d) => !isDomain(d));
      if (wrong || names.length > 40) throw new Error(wrong ? `"${wrong}" is not a domain name. Write them like shop.com, other.net` : 'Up to 40 domains');
      values.NAMECHEAP_DOMAINS = names.join(', ');
    }
    if (values.IMPACT_ACCOUNT_SID || values.IMPACT_AUTH_TOKEN) await impact.programs({ sid: values.IMPACT_ACCOUNT_SID ?? env('IMPACT_ACCOUNT_SID') ?? '', token: values.IMPACT_AUTH_TOKEN ?? env('IMPACT_AUTH_TOKEN') ?? '' });
    await storeKeys(values);
    await logActivity(userActor(me), `connected ${Object.keys(values).join(', ')}`, 'integration');
    revalidatePath('/', 'layout');
  }, 'Saved and encrypted');
}
type Tried = { ok: boolean; text: string };
/** Saves the keys of one row and asks that service for a real answer. */
async function tryKeys(id: string, values: Record<string, string>): Promise<Tried> {
  const names = Object.keys(values), before = Object.fromEntries(names.filter(isStored).map((n) => [n, storedKeys()[n]]));
  const form = new FormData();
  for (const [k, v] of Object.entries(values)) form.set(k, v);
  const saved = await saveKeysAction(form);
  if (!saved.ok) return { ok: false, text: saved.error };
  if (!(await connectorRows()).find((c) => c.id === id)?.configured) return { ok: true, text: `Saved. ${id === 'google' && has('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET') ? 'Now press Connect Google on its row' : 'It needs one more value, on its row'}` };
  const t = await testConnectionAction(id);
  if (t.ok) return { ok: true, text: `Connected. ${t.data ?? ''}`.trim() };
  if (!/\b40[013]\b|invalid|unauthori|rejected|not valid/i.test(t.error)) return { ok: false, text: `Saved, but it did not answer. ${plainError(t.error)}` };
  // A refused key is not kept, because its row would look connected. The one before it comes back.
  await forgetKeys(names);
  if (Object.keys(before).length) await storeKeys(before);
  revalidatePath('/', 'layout');
  return { ok: false, text: `It did not accept this key, so the key was not kept: ${plainError(t.error)}` };
}
/** One box for any key, or a whole message with many. A key that is refused does not touch the others. */
export async function pasteKeyAction(fd: FormData) {
  return safe(async () => {
    await requireAccess('team', 'full');
    const found = readKeys(String(fd.get('key') ?? ''), String(fd.get('service') ?? ''));
    const out: (Tried & { name: string })[] = [];
    for (const c of await connectorRows()) {
      const mine = Object.fromEntries(c.env.filter((e) => e in found).map((e) => [e, found[e]]));
      if (Object.keys(mine).length) out.push({ name: c.name, ...(await tryKeys(c.id, mine)) });
    }
    return out;
  }, 'Done. Each service has its own line below');
}
/** Takes Google's client from the file in Downloads. Its content never reaches the browser. */
export async function useGoogleFileAction() {
  return safe(async () => {
    const me = await requireAccess('team', 'full');
    await storeKeys(readGoogleFile());
    await logActivity(userActor(me), 'took the Google client from Downloads', 'integration');
    revalidatePath('/', 'layout');
  }, 'Saved and encrypted. Now press Connect Google');
}
export async function signOutAction(id: string) {
  return safe(async () => {
    const me = await requireAccess('team', 'full');
    if (!isService(id)) throw new Error('Unknown service');
    await signOut(id);
    await logActivity(userActor(me), `disconnected ${SERVICES[id].name}`, 'integration');
    revalidatePath('/', 'layout');
  }, 'Disconnected');
}
export async function forgetKeysAction(names: string[]) {
  return safe(async () => {
    const me = await requireAccess('team', 'full');
    await forgetKeys(names);
    await logActivity(userActor(me), `removed ${names.join(', ')}`, 'integration');
    revalidatePath('/', 'layout');
  }, 'Removed');
}

/** Runs a step the agent asked for, after a person pressed Confirm. The role is re-checked inside runTool. */
export async function confirmToolAction(name: string, args: Record<string, unknown>) {
  return safe(async () => {
    const me = await requireUser();
    if (!confirmLabel(name, args)) throw new Error(name === 'computer_press' ? 'That button does not wait any more. Say the task again' : 'Not a confirmable step');
    const r = await runTool(name, { ...args, user_confirmed: true }, me);
    if (!r.ok) throw new Error(String(r.result));
    revalidatePath('/', 'layout');
    return r.result;
  }, 'Done');
}

export async function testConnectionAction(id: string) {
  return safe(async () => {
    await requireAccess('team', 'full');
    switch (id) {
      case 'db': { await sql`select 1`; return 'Database reachable'; }
      case 'llm': {
        wakeAll(); // it is asked again, also when it could not answer a moment ago
        const r = await chat({ messages: [{ role: 'user', content: 'Reply with the single word OK' }], tier: 'fast' }), why = aiNote();
        if (why) throw new Error(why);
        return `Answered: ${r.model}`;
      }
      case 'ai_backup': { await jfetch('https://openrouter.ai/api/v1/key', { headers: { authorization: `Bearer ${env('OPENROUTER_API_KEY')}` } }); return 'OpenRouter accepts the key'; }
      case 'apollo': return apollo.health();
      case 'tomba': return tomba.health();
      case 'metricool': { const b = await metricool.brand(); return `Metricool: ${b.label}, ${b.networks.join(', ') || 'no networks yet'}`; }
      case 'money': { const r = await syncWallets(true); if (r.problems.length) throw new Error(r.problems.join(' · ')); return 'Ready for messages. Crypto addresses checked'; }
      case 'wallet': { const r = await syncWallets(true); if (r.problems.length) throw new Error(r.problems.join(' · ')); return `Blockchain read. ${r.added ? `${r.added} new, see Finances` : 'Nothing new'}`; }
      case 'fathom': { const n = await fathomCheck(); return `Fathom answers. ${n} recent ${n === 1 ? 'recording' : 'recordings'}`; }
      case 'cal': {
        if (has('CAL_API_KEY')) return `Cal.com: ${(await syncCal(true)).bookings} bookings read`;
        const [last] = await sql`select created_at from meetings where source = 'cal.com' order by created_at desc limit 1`;
        if (!last) throw new Error('No booking has arrived yet. Open Consultations for the four steps in Cal.com');
        return `Last booking arrived ${fmtDate(last.created_at)}`;
      }
      case 'bland': { const a = await bland.account(); return `Bland: ${a.balance === null ? 'works' : `${a.balance.toFixed(2)} left`}`; }
      case 'elevenlabs': return `ElevenLabs: ${(await listVoices()).length} voices`;
      case 'shopify': return `Shopify: ${(await transactions()).length} recent transactions`;
      case 'impact': { const p = await impact.programs(); return `impact.com: ${p.filter((x) => /^active$/i.test(x.status)).length} active programs`; }
      case 'apify': return `Apify user: ${(await apify.whoami()).data.username}`;
      case 'supabase': return `Supabase: ${(await listProjects()).length} projects`;
      case 'namecheap': { const d = await listDomains(), bad = d.find((x) => x.note); if (bad) throw new Error(`${bad.name}: ${bad.note}`); return `${d.length} ${d.length === 1 ? 'domain' : 'domains'}, next renewal ${d.map((x) => x.expires).filter(Boolean).sort()[0] ?? 'not known'}`; }
      case 'github_hq': return `GitHub: ${(await gh.me()).login}`;
      case 'vercel': return `Vercel: ${(await vercel.user()).user.username}`;
      case 'meta': if (!(await meta.metaConfigured())) { const b = await metricool.brand(); return `Through Metricool: ${['instagram', 'facebook'].filter((n) => b.linked[n]).map((n) => metricool.NETWORK[n]).join(' and ') || 'not linked there yet'}`; } return `Meta: ${(await meta.me()).name ?? (await meta.me()).id}`;
      case 'linkedin': { const l = await linkedinStatus(); if (!l.connected) throw new Error(l.expired ? 'The sign-in expired. Press Connect again' : 'Not connected'); return `LinkedIn: ${l.name}`; }
      case 'tiktok': if (!(await tiktokStatus()).connected) { const b = await metricool.brand(); if (!b.linked.tiktok) throw new Error('TikTok is not linked in Metricool any more'); return `Through Metricool: @${b.linked.tiktok}`; } return `TikTok: ${(await tiktokStats()).followers ?? 0} followers`;
      case 'google': { const g = await googleStatus(); if (!g.connected) throw new Error('Not connected'); const parts = await googleCheck(), bad = parts.filter((p) => !p.ok); if (bad.length) throw new Error(`${bad.map((p) => `${p.name}: ${p.why}`).join(' · ')}. The other parts work`); return `${g.email}: ${parts.map((p) => p.name).join(', ')} all answered`; }
      case 'email': { if (!selfProvider()) throw new Error('No sender configured'); if (signedIn().has('RESEND_API_KEY')) await signinToken('resend'); return `Configured: ${selfProvider()} (no test email sent)`; }
      default: if (!env('X')) return 'Configured (key present). No live ping available for this one.'; return '';
    }
  });
}

/** Asks every connected service at once. The browser sends actions one by one, so this is a single one. */
export async function checkAllAction() {
  return safe(async () => {
    await requireAccess('team', 'full');
    const on = (await connectorRows()).filter((c) => c.configured);
    return Promise.all(on.map(async (c) => { const r = await testConnectionAction(c.id); return { id: c.id, name: c.name, ok: r.ok, text: r.ok ? String(r.data ?? 'OK') : r.error }; }));
  });
}

/** Turns the GitHub or Vercel sign-in of this computer on or off for the CRM. */
export async function useSigninAction(which: 'github' | 'vercel', on: boolean) {
  return safe(async () => {
    const me = await requireAccess('team', 'full');
    if (which !== 'github' && which !== 'vercel') throw new Error('Unknown sign-in');
    if (!isLocal()) throw new Error('This works only when the CRM runs on your computer. Online, paste a token.');
    if (on && which === 'github' && !(await githubLogin())) throw new Error('Git on this computer is not signed in to GitHub. Sign in with GitHub Desktop once, then press this again.');
    if (on && which === 'vercel' && !findVercel()) throw new Error('The Vercel program is not on this computer. Paste a VERCEL_TOKEN instead.');
    const now = (await getSettings()).signins;
    const save = async (v: boolean) => { await saveSetting('signins', { ...now, [which]: v }); await loadStoredKeys(true); };
    await save(on);
    let who = '';
    if (on) try { who = which === 'github' ? (await gh.me()).login : (await vercel.user()).user.username; } catch (e) { await save(false); throw e; }
    await logActivity(userActor(me), `${on ? 'connected' : 'disconnected'} the ${which === 'github' ? 'GitHub' : 'Vercel'} sign-in of this computer`, 'integration');
    revalidatePath('/', 'layout');
    return who;
  }, on ? 'Connected' : 'Disconnected');
}

// ───── Meta connect wizard ─────
export async function connectMetaAction(fd: FormData) {
  return safe(async () => {
    const me = await requireAccess('team', 'full');
    const appId = String(fd.get('app_id') ?? '').trim(), appSecret = String(fd.get('app_secret') ?? '').trim(), token = String(fd.get('token') ?? '').trim();
    if (!appId || !appSecret || !token) throw new Error('Fill App ID, App Secret and the token');
    const r = await meta.connectWizard(appId, appSecret, token);
    await logActivity(userActor(me), `connected Meta (${r.pageName}${r.igUsername ? ' / @' + r.igUsername : ''})`, 'integration');
    rv('/settings/connectors', '/analytics', '/content');
    return r;
  }, 'Meta connected');
}
export async function disconnectMetaAction() {
  return safe(async () => { const me = await requireAccess('team', 'full'); await meta.disconnect(); await logActivity(userActor(me), 'disconnected Meta', 'integration'); rv('/settings/connectors'); }, 'Meta disconnected');
}
