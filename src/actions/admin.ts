'use server';
import { revalidatePath } from 'next/cache';
import { sql } from '@/lib/db';
import { checkPassword, hashPassword, requireAccess, requireUser } from '@/lib/auth';
import { logActivity, userActor } from '@/lib/activity';
import { ROLES, type Role } from '@/lib/rbac';
import { randomToken } from '@/lib/crypto';
import { appUrl, env, fromEnv, has } from '@/lib/env';
import { getSettings, saveSetting, type Settings } from '@/lib/settings';
import { safe } from './safe';
import { activeProvider, chat, claude, claudeError, model, type Tier } from '@/lib/llm';
import { forgetKeys, isStorable, isStored, storeKeys } from '@/lib/stored-keys';
import * as apify from '@/lib/integrations/apify';
import * as hunter from '@/lib/integrations/hunter';
import * as gh from '@/lib/integrations/github';
import * as vercel from '@/lib/integrations/vercel';
import * as meta from '@/lib/integrations/meta';
import { creds as metaCredsFn } from '@/lib/integrations/meta';
import * as postiz from '@/lib/integrations/postiz';
import { listProjects } from '@/lib/integrations/supabase';
import { listDomains } from '@/lib/integrations/namecheap';
import { emailProvider } from '@/lib/integrations/email';
import { googleStatus } from '@/lib/integrations/google';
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
    rv('/settings/site', '/settings/brand', '/agents', '/outreach', '/dashboard');
  }, 'Saved');
}

// ───── Connections ─────
export type Conn = { id: string; name: string; group: string; configured: boolean; detail: string; env: string[]; docs?: string; free?: string; /** Keys this row accepts in the Connect form. */ keys?: { name: string; secret: boolean; set: 'env' | 'saved' | null }[] };

export async function connectionList(): Promise<Conn[]> {
  const g = await googleStatus().catch(() => ({ connected: false } as { connected: boolean; email?: string }));
  const llm = activeProvider();
  const metaCreds = await metaCredsFn().catch(() => null);
  const list: Conn[] = [
    { id: 'db', name: 'Database (Supabase / Postgres)', group: 'Core', configured: has('DATABASE_URL'), detail: 'Leads, messages, payments, team', env: ['DATABASE_URL'], free: 'Supabase free tier' },
    { id: 'llm', name: 'Claude (the brain of every agent)', group: 'Core', configured: llm === 'anthropic', detail: llm === 'anthropic' ? `Chat and writing: ${model(llm, 'smart')} · Builder: ${model(llm, 'code')} · Classifying: ${model(llm, 'fast')}` : llm === 'template' ? 'Not connected. Agents run on built-in templates until you add your key.' : `Running on ${llm}. Add a Claude key to switch every agent to Claude.`, env: ['ANTHROPIC_API_KEY'], docs: 'https://platform.claude.com/settings/keys' },
    { id: 'ai_backup', name: 'Backup AI (Gemini, Groq, OpenRouter)', group: 'Core', configured: has('GEMINI_API_KEY') || has('GROQ_API_KEY') || has('OPENROUTER_API_KEY'), detail: 'Used only when no Claude key is set', env: ['GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY'], docs: 'https://aistudio.google.com/apikey' },
    { id: 'apify', name: 'Apify (lead scraping)', group: 'Leads', configured: has('APIFY_TOKEN'), detail: 'Google Maps + Instagram lead agents', env: ['APIFY_TOKEN'], free: '$5/month free credit', docs: 'https://console.apify.com/settings/integrations' },
    { id: 'hunter', name: 'Hunter (email finder)', group: 'Leads', configured: has('HUNTER_API_KEY'), detail: 'Optional. Finds emails for businesses with a domain', env: ['HUNTER_API_KEY'], free: '50 credits/month' },
    { id: 'email', name: 'Email sending', group: 'Outreach', configured: !!emailProvider(), detail: emailProvider() ? `Sending via ${emailProvider()}` : 'Set RESEND_API_KEY or SMTP_*', env: ['RESEND_API_KEY', 'OUTREACH_FROM', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS'], free: 'Resend 100/day free', docs: 'https://resend.com/api-keys' },
    { id: 'reply', name: 'Reply webhook', group: 'Outreach', configured: has('REPLY_WEBHOOK_SECRET'), detail: 'POST /api/webhooks/reply with x-webhook-secret', env: ['REPLY_WEBHOOK_SECRET'] },
    { id: 'cal', name: 'Cal.com (meetings)', group: 'Outreach', configured: has('CAL_WEBHOOK_SECRET'), detail: 'Webhook → /api/webhooks/cal marks meeting_booked', env: ['CAL_WEBHOOK_SECRET', 'CAL_BOOKING_URL'], free: 'Free plan', docs: 'https://cal.com/docs/developing/guides/automation/webhooks' },
    { id: 'google', name: 'Google (Calendar, Meet, Gmail, Drive)', group: 'Workspace', configured: g.connected, detail: g.connected ? `Connected as ${g.email}` : has('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET') ? 'Ready. Click Connect' : 'Set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET', env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'], free: 'Free', docs: 'https://console.cloud.google.com/apis/credentials' },
    { id: 'supabase', name: 'Supabase (all your projects)', group: 'Workspace', configured: has('SUPABASE_ACCESS_TOKEN'), detail: 'Shows your Supabase projects and their state in My accounts', env: ['SUPABASE_ACCESS_TOKEN'], docs: 'https://supabase.com/dashboard/account/tokens' },
    { id: 'namecheap', name: 'Namecheap (domains)', group: 'Workspace', configured: has('NAMECHEAP_API_USER', 'NAMECHEAP_API_KEY', 'NAMECHEAP_CLIENT_IP'), detail: 'Lists your domains and renewal dates. Turn on API access in Namecheap and whitelist your IP', env: ['NAMECHEAP_API_USER', 'NAMECHEAP_API_KEY', 'NAMECHEAP_CLIENT_IP'], docs: 'https://ap.www.namecheap.com/settings/tools/apiaccess/' },
    { id: 'github_hq', name: 'GitHub: your repos', group: 'Builder', configured: has('GITHUB_TOKEN_HQ'), detail: 'Portfolio site + CRM (Builder agent opens PRs)', env: ['GITHUB_TOKEN_HQ'], free: 'Free', docs: 'https://github.com/settings/personal-access-tokens/new' },
    { id: 'github_clients', name: 'GitHub: clients org', group: 'Builder', configured: has('GITHUB_TOKEN_CLIENTS'), detail: 'Client projects only (the only token Client builders can use)', env: ['GITHUB_TOKEN_CLIENTS'], free: 'Free' },
    { id: 'vercel', name: 'Vercel', group: 'Builder', configured: has('VERCEL_TOKEN'), detail: 'Creates client projects; previews come from the GitHub integration', env: ['VERCEL_TOKEN', 'VERCEL_TEAM_ID'], docs: 'https://vercel.com/account/tokens' },
    { id: 'meta', name: 'Meta (Instagram + Facebook)', group: 'Social', configured: metaCreds ? true : false, detail: metaCreds ? `Connected: ${metaCreds.pageName ?? 'Page'}${metaCreds.igUsername ? ' · @' + metaCreds.igUsername : ''} (${metaCreds.source})` : 'Publish posts, read follower stats. Use the Connect wizard below', env: ['META_ACCESS_TOKEN', 'META_IG_USER_ID', 'META_PAGE_ID'], free: 'Free', docs: 'https://developers.facebook.com/docs/instagram-platform' },
    { id: 'windsor', name: 'Windsor.ai (TikTok & more stats)', group: 'Social', configured: has('WINDSOR_API_KEY'), detail: 'Analytics from TikTok and other platforms', env: ['WINDSOR_API_KEY'], free: 'Free for 1 source' },
    { id: 'postiz', name: 'Postiz (scheduler)', group: 'Social', configured: has('POSTIZ_URL', 'POSTIZ_API_KEY'), detail: 'Optional: TikTok, LinkedIn, X, YouTube posting', env: ['POSTIZ_URL', 'POSTIZ_API_KEY'], free: 'Self-hosted free' },
    { id: 'bland', name: 'Phone calls (Bland)', group: 'Voice', configured: has('BLAND_API_KEY'), detail: 'Seifo can call your phone (pay-per-minute, opt-in)', env: ['BLAND_API_KEY'] },
  ];
  const plainText = ['NAMECHEAP_API_USER', 'NAMECHEAP_CLIENT_IP', 'OUTREACH_FROM', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'CAL_BOOKING_URL', 'VERCEL_TEAM_ID', 'POSTIZ_URL', 'GOOGLE_CLIENT_ID'];
  return list.map((c) => ({ ...c, keys: c.env.filter(isStorable).map((name) => ({ name, secret: !plainText.includes(name), set: fromEnv(name) ? 'env' as const : isStored(name) ? 'saved' as const : null })) }));
}

/** Saves keys pasted in a Connections row (owner only). A Claude key is checked with Anthropic before it is stored. */
export async function saveKeysAction(fd: FormData) {
  return safe(async () => {
    const me = await requireAccess('team', 'full');
    const values: Record<string, string> = {};
    for (const [k, v] of fd.entries()) if (isStorable(k) && typeof v === 'string' && v.trim()) values[k] = v.trim();
    if (!Object.keys(values).length) throw new Error('Paste at least one value');
    if (values.ANTHROPIC_API_KEY) await claude(values.ANTHROPIC_API_KEY).models.list({ limit: 1 }).catch((e) => { throw claudeError(e); });
    await storeKeys(values);
    await logActivity(userActor(me), `connected ${Object.keys(values).join(', ')}`, 'integration');
    revalidatePath('/', 'layout');
  }, 'Saved and encrypted');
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
    if (!confirmLabel(name)) throw new Error('Not a confirmable step');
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
      case 'llm': { const tiers: Tier[] = ['fast', 'smart', 'code']; const rs = await Promise.all(tiers.map((tier) => chat({ messages: [{ role: 'user', content: 'Reply with the single word OK' }], tier, maxTokens: 10 }))); return `Answered: ${rs.map((r) => r.model).join(', ')}`; }
      case 'apify': return `Apify user: ${(await apify.whoami()).data.username}`;
      case 'supabase': return `Supabase: ${(await listProjects()).length} projects`;
      case 'namecheap': return `Namecheap: ${(await listDomains()).length} domains`;
      case 'hunter': { await hunter.account(); return 'Hunter OK'; }
      case 'github_hq': return `GitHub: ${(await gh.me('hq')).login}`;
      case 'github_clients': return `GitHub: ${(await gh.me('clients')).login}`;
      case 'vercel': return `Vercel: ${(await vercel.user()).user.username}`;
      case 'meta': return `Meta: ${(await meta.me()).name ?? (await meta.me()).id}`;
      case 'postiz': return `Postiz channels: ${(await postiz.integrations()).length}`;
      case 'google': { const g = await googleStatus(); if (!g.connected) throw new Error('Not connected'); return `Google: ${g.email}`; }
      case 'email': { if (!emailProvider()) throw new Error('No sender configured'); return `Configured: ${emailProvider()} (no test email sent)`; }
      default: if (!env('X')) return 'Configured (key present). No live ping available for this one.'; return '';
    }
  });
}

// ───── Builder: change requests ─────
export async function changeRequestAction(id: string, op: 'preview' | 'publish' | 'revert') {
  return safe(async () => {
    const me = await requireAccess('demos', 'edit');
    const [cr] = await sql`select scope from change_requests where id = ${id}`;
    if (!cr) throw new Error('Not found');
    const tool = `${cr.scope === 'hq' ? 'site' : 'client'}_${op === 'preview' ? 'check_preview' : op}`;
    const r = await runTool(tool, { change_request: id, user_confirmed: true }, me);
    if (!r.ok) throw new Error(String(r.result));
    rv('/builder', '/projects');
    return r.result;
  });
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
