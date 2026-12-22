'use server';
import { revalidatePath } from 'next/cache';
import { sql } from '@/lib/db';
import { checkPassword, hashPassword, requireAccess, requireUser } from '@/lib/auth';
import { logActivity, userActor } from '@/lib/activity';
import { ROLES, type Role } from '@/lib/rbac';
import { randomToken } from '@/lib/crypto';
import { appUrl, env, fromEnv, has, signedIn, signins, storedKeys, vercelReady } from '@/lib/env';
import { getSettings, saveSetting, type Settings } from '@/lib/settings';
import { safe } from './safe';
import { aiNote, chat, MODEL, SPARE, wakeAll } from '@/lib/llm';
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
import { fathomCheck } from '@/lib/meeting-notes';
import * as gh from '@/lib/integrations/github';
import * as vercel from '@/lib/integrations/vercel';
import * as meta from '@/lib/integrations/meta';
import { creds as metaCredsFn } from '@/lib/integrations/meta';
import { listProjects } from '@/lib/integrations/supabase';
import { readKeys } from '@/lib/key-kinds';
import { domainNames, isDomain, listDomains, namecheapConfigured } from '@/lib/integrations/namecheap';
import { selfProvider } from '@/lib/integrations/email';
import { fmtDate, plainError } from '@/lib/util';
import * as metricool from '@/lib/integrations/metricool';
import { endedSignins, isService, SERVICES, signinToken, signOut, type ServiceId } from '@/lib/integrations/signin';
import { googleCheck, googleStatus, readGoogleFile } from '@/lib/integrations/google';
import { checkCrmAddress, isLocal, linksArePublic, publicUrl } from '@/lib/local';
import { linkedinConfigured, linkedinStatus } from '@/lib/integrations/linkedin';
import * as impact from '@/lib/integrations/impact';
import { tiktokConfigured, tiktokStats, tiktokStatus } from '@/lib/integrations/tiktok';
import { confirmLabel, runTool } from '@/lib/agents/tools';

const rv = (...p: string[]) => p.forEach((x) => revalidatePath(x));

// ───── Team ─────
export async function inviteAction(fd: FormData) {
  return safe(async () => {
    const me = await requireAccess('team', 'full');
    const email = String(fd.get('email') ?? '').trim().toLowerCase();
    const role = String(fd.get('role')) as Role;
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email');
    if (!ROLES.includes(role)) throw new Error('Pick a role');
    const token = randomToken(24);
    const [exists] = await sql`select id, status from users where email = ${email}`;
    if (exists && exists.status === 'active') throw new Error('That person already has an account');
    if (exists) await sql`update users set role = ${role}, invite_token = ${token}, invite_expires = now() + interval '7 days', status = 'invited' where id = ${exists.id}`;
    else await sql`insert into users (email, role, status, invite_token, invite_expires) values (${email}, ${role}, 'invited', ${token}, now() + interval '7 days')`;
    await logActivity(userActor(me), `invited ${email} as ${role}`, 'user');
    rv('/settings/team');
    return { link: `${appUrl()}/accept-invite/${token}` };
  }, 'Invite created. Copy the link and send it');
}

export async function changeRoleAction(id: string, role: Role) {
  return safe(async () => {
    const me = await requireAccess('team', 'full');
    if (!ROLES.includes(role)) throw new Error('bad role');
    if (id === me.id && role !== 'owner') throw new Error("You can't demote yourself");
    await sql`update users set role = ${role} where id = ${id}`;
    await logActivity(userActor(me), `changed role → ${role}`, 'user', id);
    rv('/settings/team');
  });
}

export async function setUserStatusAction(id: string, status: 'active' | 'disabled') {
  return safe(async () => {
    const me = await requireAccess('team', 'full');
    if (id === me.id) throw new Error("You can't disable yourself");
    await sql`update users set status = ${status} where id = ${id} and password_hash is not null`;
    await logActivity(userActor(me), `${status === 'disabled' ? 'disabled' : 'enabled'} user`, 'user', id);
    rv('/settings/team');
  });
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
    const me = await requireAccess('team', 'full');
    await saveSetting(key, value);
    await logActivity(userActor(me), `saved ${key} settings`, 'settings');
    rv('/settings/site', '/settings/ai', '/settings/notifications', '/agents', '/outreach', '/dashboard');
  }, 'Saved');
}

// ───── Connections ─────
export type Conn = { id: string; name: string; group: string; configured: boolean; detail: string; env: string[]; docs?: string; free?: string; /** Keys this row accepts in the Connect form. */ keys?: { name: string; secret: boolean; set: 'env' | 'saved' | null }[]; /** Connects with a sign-in instead of a key. */ signin?: { id: string; on: boolean; ended: boolean }; /** It was connected, but the service ended the sign-in. */ ended?: boolean };

export async function connectionList(): Promise<Conn[]> {
  const g = await googleStatus().catch((): Awaited<ReturnType<typeof googleStatus>> => ({ connected: false }));
  const li = await linkedinStatus().catch(() => ({ connected: false } as Awaited<ReturnType<typeof linkedinStatus>>));
  const tt = await tiktokStatus().catch(() => ({ connected: false } as Awaited<ReturnType<typeof tiktokStatus>>));
  const metaCreds = await metaCredsFn().catch(() => null);
  const ended = await endedSignins();
  const wallets = (await getSettings()).payments.methods.filter((m) => m.type === 'crypto');
  const list: Conn[] = [
    { id: 'db', name: 'Database (Supabase / Postgres)', group: 'Core', configured: has('DATABASE_URL'), detail: 'Leads, messages, payments, team', env: ['DATABASE_URL'], free: 'Supabase free tier' },
    { id: 'public', name: 'Public address', group: 'Core', configured: linksArePublic(), detail: linksArePublic() ? `Clients open demos and payment links at ${publicUrl()}` : 'Demo, payment and unsubscribe links only open on this computer. Put the CRM on Vercel with the same database and AUTH_SECRET, then paste its https address', env: ['PUBLIC_URL'] },
    { id: 'llm', name: 'Gemini (the AI of everything)', group: 'Core', configured: has('GEMINI_API_KEY'), detail: aiNote() ?? `One model for the chat, the voice and every agent: ${MODEL}. 500 free answers a day, and its spare, ${SPARE}, gives 500 more`, env: ['GEMINI_API_KEY'], free: 'Free', docs: 'https://aistudio.google.com/apikey' },
    { id: 'ai_backup', name: 'OpenRouter (spare AI)', group: 'Core', configured: has('OPENROUTER_API_KEY'), detail: 'Its free models answer when Google does not. It works by itself, there is nothing to choose', env: ['OPENROUTER_API_KEY'], free: 'Free models', docs: 'https://openrouter.ai/keys' },
    { id: 'apify', name: 'Apify (lead scraping)', group: 'Leads', configured: has('APIFY_TOKEN'), detail: 'Google Business, Instagram and LinkedIn lead agents, plus emails from Facebook pages', env: ['APIFY_TOKEN'], free: '$5/month free credit', docs: 'https://console.apify.com/settings/integrations' },
    { id: 'apollo', name: 'Apollo (decision makers)', group: 'Leads', configured: has('APOLLO_API_KEY'), detail: 'Finds the owner or manager of a lead and their work email, one Apollo credit per email. Press Find emails on a lead that has a website', env: ['APOLLO_API_KEY'], docs: 'https://app.apollo.io/#/settings/integrations/api' },
    { id: 'email', name: 'Email sending', group: 'Outreach', configured: !!selfProvider(), detail: selfProvider() ? 'Emails you about leads, clients and payments. Cold emails to leads go out from your own Gmail instead, because Resend does not allow them' : 'Sign in to Resend, or connect Google and the CRM uses your Gmail', env: ['RESEND_API_KEY', 'OUTREACH_FROM', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS'], free: 'Resend 100/day free', docs: 'https://resend.com/api-keys' },
    { id: 'reply', name: 'Reply webhook', group: 'Outreach', configured: has('REPLY_WEBHOOK_SECRET'), detail: 'POST /api/webhooks/reply with x-webhook-secret', env: ['REPLY_WEBHOOK_SECRET'] },
    { id: 'fathom', name: 'Fathom (joins your meetings)', group: 'Meetings', configured: has('FATHOM_API_KEY'), detail: has('FATHOM_API_KEY') ? 'Its note taker joins your calls by itself. The notes, the tasks and what was said come into the CRM after each call' : 'A note taker that joins your Google Meet, Zoom and Teams calls by itself. Make a free account with your Google account, set Auto-capture to All Meetings, then make a key in Settings, API Access. For a call in Egyptian Arabic use the Record button on the Meetings page as well', env: ['FATHOM_API_KEY'], free: 'Free plan', docs: 'https://fathom.video/customize#api-access-header' },
    { id: 'cal', name: 'Cal.com (consultations)', group: 'Meetings', configured: has('CAL_WEBHOOK_SECRET') || has('CAL_API_KEY'), detail: has('CAL_API_KEY') ? 'Bookings come by themselves, and older ones are read with your key. They are in Consultations' : 'New bookings come by themselves and are in Consultations. To also read the older ones, paste an API key (Cal.com, Settings, Developer, API keys)', env: ['CAL_API_KEY', 'CAL_WEBHOOK_SECRET', 'CAL_BOOKING_URL'], free: 'Free plan', docs: 'https://app.cal.com/settings/developer/api-keys' },
    { id: 'shopify', name: 'Shopify Partner', group: 'Workspace', configured: has('SHOPIFY_PARTNER_ID', 'SHOPIFY_PARTNER_TOKEN'), detail: 'Your Partner earnings in My accounts. The ID is the number in your partners.shopify.com address; the token comes from Dev Dashboard → Organization settings → Users → Security → Partner API clients', env: ['SHOPIFY_PARTNER_ID', 'SHOPIFY_PARTNER_TOKEN'], docs: 'https://dev.shopify.com/dashboard/' },
    { id: 'impact', name: 'impact.com (affiliate)', group: 'Workspace', configured: has('IMPACT_ACCOUNT_SID', 'IMPACT_AUTH_TOKEN'), detail: 'Your programs, commissions and affiliate links. In impact.com: your profile → Settings → Technical → API → Create Access Token, with read access to Actions and Programs, and write access to Tracking Links', env: ['IMPACT_ACCOUNT_SID', 'IMPACT_AUTH_TOKEN'], docs: 'https://app.impact.com' },
    { id: 'google', name: 'Google (Calendar, Meet, Gmail, Drive, Sheets, Docs, YouTube)', group: 'Workspace', configured: g.connected, ended: g.ended, detail: g.connected ? `Connected as ${g.email}. Cold emails go out from this Gmail, and answers are read from it` : g.ended ? 'Google ended the sign-in. Press Sign in again. It happens every 7 days until you press Publish app in Google' : has('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET') ? 'Ready. Press Connect Google' : 'Set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET', env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'], free: 'Free', docs: 'https://console.cloud.google.com/apis/credentials' },
    { id: 'supabase', name: 'Supabase (all your projects)', group: 'Workspace', configured: has('SUPABASE_ACCESS_TOKEN'), detail: 'Shows your Supabase projects and their state in My accounts', env: ['SUPABASE_ACCESS_TOKEN'], docs: 'https://supabase.com/dashboard/account/tokens' },
    { id: 'namecheap', name: 'Namecheap (domains)', group: 'Workspace', configured: namecheapConfigured(), detail: 'Your domains and their renewal dates in My accounts. Type your domain names in the first box, with commas; no key is needed. The other three are for accounts where Namecheap allows its API', env: ['NAMECHEAP_DOMAINS', 'NAMECHEAP_API_USER', 'NAMECHEAP_API_KEY', 'NAMECHEAP_CLIENT_IP'], docs: 'https://ap.www.namecheap.com/settings/tools/apiaccess/' },
    { id: 'github_hq', name: 'GitHub (your repos)', group: 'Workspace', configured: has('GITHUB_TOKEN_HQ'), detail: signins().github ? 'Uses the GitHub sign-in of this computer. Your repositories are in My accounts' : 'Shows your repositories in My accounts. The CRM only reads them', env: ['GITHUB_TOKEN_HQ'], free: 'Free', docs: 'https://github.com/settings/personal-access-tokens/new' },
    { id: 'vercel', name: 'Vercel (your sites)', group: 'Workspace', configured: vercelReady(), detail: `${signins().vercel && !has('VERCEL_TOKEN') ? 'Uses the Vercel sign-in of this computer. ' : ''}Shows your sites and whether they are live in My accounts`, env: ['VERCEL_TOKEN', 'VERCEL_TEAM_ID'], docs: 'https://vercel.com/account/tokens' },
    { id: 'meta', name: 'Meta (Instagram + Facebook)', group: 'Social', configured: metaCreds ? true : false, detail: metaCreds ? `Connected: ${metaCreds.pageName ?? 'Page'}${metaCreds.igUsername ? ' · @' + metaCreds.igUsername : ''} (${metaCreds.source})` : 'Publish posts, read follower stats. Use the Connect wizard below', env: ['META_ACCESS_TOKEN', 'META_IG_USER_ID', 'META_PAGE_ID'], free: 'Free', docs: 'https://developers.facebook.com/docs/instagram-platform' },
    { id: 'tiktok', name: 'TikTok (your account)', group: 'Social', configured: tt.connected, detail: tt.connected ? `Connected as ${tt.username ? '@' + tt.username : tt.name}. Reads your videos and sends new ones to your TikTok inbox` : tiktokConfigured() ? 'Ready. Press Connect TikTok' : `Create an app on TikTok for Developers with Login Kit (${isLocal() ? 'Desktop' : 'Web'}), Display API and Content Posting API, add the redirect address shown below, then paste its key and secret`, env: ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'], free: 'Free', docs: 'https://developers.tiktok.com/apps' },
    { id: 'linkedin', name: 'LinkedIn (your account)', group: 'Social', configured: li.connected, ended: li.expired, detail: li.connected ? `Connected as ${li.name} until ${li.expires?.slice(0, 10)}. Posts to your profile from Content or by asking Seifo` : li.expired ? 'The sign-in expired (LinkedIn allows 60 days). Press Sign in again' : linkedinConfigured() ? 'Ready. Press Connect LinkedIn' : 'Create an app on LinkedIn, add the products "Sign In with LinkedIn using OpenID Connect" and "Share on LinkedIn", then paste its Client ID and Secret', env: ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET'], free: 'Free', docs: 'https://www.linkedin.com/developers/apps' },
    { id: 'metricool', name: 'Metricool (post on every network)', group: 'Social', configured: has('METRICOOL'), detail: 'Publishes your posts on the networks you connected in Metricool: Instagram, Facebook, YouTube, TikTok and more. No developer app is needed', env: [], free: 'Free plan', docs: 'https://app.metricool.com' },
    { id: 'money', name: 'Money messages from your phone', group: 'Money', configured: linksArePublic(), detail: linksArePublic() ? 'Vodafone Cash, InstaPay, Telda and bank messages. Your phone sends them to the address in Finances' : 'Vodafone Cash, InstaPay and Telda have no sign-in for other apps. When the CRM is online, your phone can forward their messages. Steps are in Finances', env: [] },
    { id: 'wallet', name: 'Trust Wallet', group: 'Money', configured: wallets.length > 0, detail: wallets.length ? `Watches ${wallets.map((w) => `${w.label} (${w.value.slice(0, 6)}…${w.value.slice(-4)})`).join(', ')}. What arrives shows in Finances` : 'Paste your public wallet address, nothing else. The CRM reads the public blockchain for free and shows what arrives. It can never move money', env: [], free: 'Free' },
    { id: 'elevenlabs', name: 'ElevenLabs (Seifo\'s voice)', group: 'Voice', configured: has('ELEVENLABS_API_KEY'), detail: 'Natural Arabic and English speech. Without it Seifo uses the browser voice. Choose the voice in AI and voice', env: ['ELEVENLABS_API_KEY'], docs: 'https://elevenlabs.io/app/settings/api-keys' },
  ];
  const plainText = ['PUBLIC_URL', 'NAMECHEAP_DOMAINS', 'NAMECHEAP_API_USER', 'NAMECHEAP_CLIENT_IP', 'OUTREACH_FROM', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'CAL_BOOKING_URL', 'VERCEL_TEAM_ID', 'SHOPIFY_PARTNER_ID', 'IMPACT_ACCOUNT_SID', 'GOOGLE_CLIENT_ID', 'LINKEDIN_CLIENT_ID', 'TIKTOK_CLIENT_KEY'];
  const bySignin: Record<string, ServiceId> = { elevenlabs: 'elevenlabs', apify: 'apify', apollo: 'apollo', email: 'resend', metricool: 'metricool', supabase: 'supabase', ai_backup: 'openrouter' };
  return list.map((c) => ({ ...c, signin: bySignin[c.id] ? { id: bySignin[c.id], on: signedIn().has(SERVICES[bySignin[c.id]].key), ended: ended.has(bySignin[c.id]) } : undefined, keys: c.env.filter(isStorable).map((name) => ({ name, secret: !plainText.includes(name), set: fromEnv(name) ? 'env' as const : isStored(name) ? 'saved' as const : null })) }));
}

/** Saves keys pasted in a Connections row (owner only). */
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
  if (!(await connectionList()).find((c) => c.id === id)?.configured) return { ok: true, text: `Saved. ${id === 'google' && has('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET') ? 'Now press Connect Google on its row' : 'It needs one more value, on its row'}` };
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
    for (const c of await connectionList()) {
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
    if (!confirmLabel(name, args)) throw new Error('Not a confirmable step');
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
      case 'elevenlabs': return `ElevenLabs: ${(await listVoices()).length} voices`;
      case 'shopify': return `Shopify: ${(await transactions()).length} recent transactions`;
      case 'impact': { const p = await impact.programs(); return `impact.com: ${p.filter((x) => /^active$/i.test(x.status)).length} active programs`; }
      case 'apify': return `Apify user: ${(await apify.whoami()).data.username}`;
      case 'supabase': return `Supabase: ${(await listProjects()).length} projects`;
      case 'namecheap': { const d = await listDomains(), bad = d.find((x) => x.note); if (bad) throw new Error(`${bad.name}: ${bad.note}`); return `${d.length} ${d.length === 1 ? 'domain' : 'domains'}, next renewal ${d.map((x) => x.expires).filter(Boolean).sort()[0] ?? 'not known'}`; }
      case 'github_hq': return `GitHub: ${(await gh.me()).login}`;
      case 'vercel': return `Vercel: ${(await vercel.user()).user.username}`;
      case 'meta': return `Meta: ${(await meta.me()).name ?? (await meta.me()).id}`;
      case 'linkedin': { const l = await linkedinStatus(); if (!l.connected) throw new Error(l.expired ? 'The sign-in expired. Press Connect again' : 'Not connected'); return `LinkedIn: ${l.name}`; }
      case 'tiktok': return `TikTok: ${(await tiktokStats()).followers ?? 0} followers`;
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
    const on = (await connectionList()).filter((c) => c.configured);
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
    rv('/settings/connections', '/analytics', '/content');
    return r;
  }, 'Meta connected');
}
export async function disconnectMetaAction() {
  return safe(async () => { const me = await requireAccess('team', 'full'); await meta.disconnect(); await logActivity(userActor(me), 'disconnected Meta', 'integration'); rv('/settings/connections'); }, 'Meta disconnected');
}
