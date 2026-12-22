// Tools the Seifo agent can call (text chat, voice, Builder). Every tool declares the permission it needs;
// the chat engine only *offers* tools the user's role allows, and run() re-checks server-side before executing.
import { CATEGORIES, cleanCategory } from '../profit';
import { profit } from '../money';
import * as impact from '../integrations/impact';
import { sql } from '../db';
import { can, type Level, type Resource, type Role } from '../rbac';
import { agentActor, logActivity } from '../activity';
import { getSettings } from '../settings';
import { vercelReady } from '../env';
import type { ToolDef } from '../llm';
import * as gh from '../integrations/github';
import * as vercel from '../integrations/vercel';
import * as google from '../integrations/google';
import { publishLinkedIn } from '../integrations/linkedin';
import { callOwner } from '../integrations/bland';
import { findEmails, startResearch, syncAllRunning, upsertLead } from './leads';
import { syncWallets, waiting } from '../money-in';
import { ensureDemo } from './demo';
import { approveForCompany, approveMessage, createDrafts, sendDueEmails } from './outreach';
import { writeProposal } from './proposals';
import { generateCaptions } from './content';
import { funnel, syncSocial, weeklyReport } from './analytics';
import { errMsg, TZ } from '../util';
import { createMeeting } from '../meetings';
import { isClient, markClient } from '../clients';
import { notify } from '../notify';
import { news } from '../news';
import { basename } from 'node:path';
import { findVideos, pickVideo } from '../media';
import { analyzeVideo, postFromVideo, type Analysis } from './video';
import { socialReport } from './social';
import { publishPost } from './content';
import * as pc from '../computer';
import { isLocal, publicUrl } from '../local';
import { buildLeadDemo, buildSite, CODE_DEFAULT, folderTask } from './sites';
import { studyLead } from './study';

export type ToolUser = { id: string; name: string; email: string; role: Role };
export type Tool = {
  def: ToolDef;
  needs: [Resource, Level];
  run: (a: Record<string, unknown>, u: ToolUser) => Promise<unknown>;
};

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d);
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required });
const S = (description: string) => ({ type: 'string', description });

/** Which GitHub token a role may use. Client builders can NEVER get the HQ token (so they can never touch Seif's site). */
const scopeFor = (u: ToolUser, wanted: 'hq' | 'clients'): 'hq' | 'clients' => {
  if (wanted === 'hq' && !can(u.role, 'site', 'edit')) throw new Error('Forbidden: only the owner can change the main site.');
  return wanted;
};

async function findLead(u: ToolUser, ref: unknown) {
  const r = str(ref);
  if (!r) throw new Error('Specify a lead (id or business name).');
  const uuid = /^[0-9a-f-]{36}$/i.test(r);
  const rows = uuid ? await sql`select * from companies where id = ${r}` : await sql`select * from companies where name ilike ${'%' + r + '%'} or instagram ilike ${'%' + r.replace('@', '') + '%'} order by score desc limit 2`;
  const c = rows[0];
  if (!c) throw new Error(`No lead found for "${r}"`);
  if (u.role === 'client_builder' && c.assigned_to !== u.id) throw new Error('Forbidden: this lead is not assigned to you.');
  return c;
}

const brief = (c: Record<string, unknown>) => ({ id: c.id, name: c.name, status: c.status, industry: c.industry, city: c.city, channel: c.channel_pref, instagram: c.instagram, phone: c.phone, score: c.score });

async function repoFor(scope: 'hq' | 'clients', repoArg: unknown) {
  const s = await getSettings();
  const repo = str(repoArg) ?? (scope === 'hq' ? s.site.repo : '');
  if (!repo) throw new Error(scope === 'hq' ? 'Set the site repo in Settings → Site (owner/repo).' : 'Specify the client repo as owner/repo.');
  if (scope === 'clients' && s.clients.org && !repo.toLowerCase().startsWith(s.clients.org.toLowerCase() + '/')) throw new Error(`Client builders may only touch repos in ${s.clients.org}.`);
  if (scope === 'hq' && repoArg && repo !== s.site.repo) throw new Error(`The HQ token is restricted to ${s.site.repo}.`);
  return { repo, branch: s.site.branch || 'main' };
}

export type FileEdit = { path: string; edits?: { find: string; replace: string }[]; content?: string; delete?: boolean };
const READ_CHUNK = 60_000;

/** Turns the agent's edits into final file contents. Refuses anything that could silently wipe or garble a file. */
export async function resolveEdits(files: FileEdit[], read: (path: string) => Promise<string | null>): Promise<gh.FileChange[]> {
  const out: gh.FileChange[] = [];
  for (const f of files) {
    const current = await read(f.path);
    if (f.delete === true) {
      if (current === null) throw new Error(`${f.path} does not exist`);
      out.push({ path: f.path, content: null });
    } else if (f.edits?.length) {
      if (current === null) throw new Error(`${f.path} does not exist. Send content to create it.`);
      let next = current;
      for (const e of f.edits) {
        const hits = e.find ? next.split(e.find).length - 1 : 0;
        if (hits !== 1) throw new Error(`${f.path}: the text to replace was found ${hits} times, it must be found exactly once: "${String(e.find).slice(0, 80)}"`);
        next = next.replace(e.find, () => e.replace);
      }
      out.push({ path: f.path, content: next });
    } else if (typeof f.content === 'string' && f.content.length) {
      if (current !== null) throw new Error(`${f.path} already exists. Use edits so the rest of the file is kept.`);
      out.push({ path: f.path, content: f.content });
    } else throw new Error(`${f.path}: give edits, content or delete`);
  }
  return out;
}

async function savePr(scope: 'hq' | 'clients', repo: string, pr: { number: number; url: string; branch: string; sha: string }, title: string, summary: string, u: ToolUser, revertOf?: string) {
  const [r] = await sql`insert into change_requests (scope, repo, pr_number, pr_url, branch, head_sha, title, summary, created_by, revert_of)
    values (${scope}, ${repo}, ${pr.number}, ${pr.url}, ${pr.branch}, ${pr.sha}, ${title}, ${summary}, ${u.name}, ${revertOf ?? null}) returning id`;
  await logActivity(agentActor('builder'), `opened PR #${pr.number}: ${title}`, 'change_request', r.id, { repo, by: u.name });
  return r.id as string;
}

const codeTools = (scope: 'hq' | 'clients'): Tool[] => {
  const prefix = scope === 'hq' ? 'site' : 'client';
  const needs: [Resource, Level] = scope === 'hq' ? ['site', 'edit'] : ['demos', 'edit'];
  const repoProp = scope === 'clients' ? { repo: S('Client repo as owner/name') } : {};
  return [
    {
      def: { name: `${prefix}_list_files`, description: `List files in ${scope === 'hq' ? "Seif's own website repo" : 'a client project repo'} directory.`, parameters: obj({ ...repoProp, dir: S('Directory path, empty for root') }) },
      needs,
      run: async (a, u) => { const { repo, branch } = await repoFor(scopeFor(u, scope), a.repo); return gh.listFiles(scope, repo, branch, str(a.dir) ?? ''); },
    },
    {
      def: { name: `${prefix}_read_file`, description: 'Read a text file from the repo. Long files come in parts: if next_offset is set, call again with it to read the rest.', parameters: obj({ ...repoProp, path: S('File path'), offset: { type: 'number', description: 'Character offset to start from (default 0)' } }, ['path']) },
      needs,
      run: async (a, u) => { const { repo, branch } = await repoFor(scopeFor(u, scope), a.repo); const f = await gh.readFile(scope, repo, branch, String(a.path)); const from = Math.max(0, num(a.offset, 0)); const end = from + READ_CHUNK; return { path: a.path, content: f.content.slice(from, end), total_chars: f.content.length, next_offset: end < f.content.length ? end : null }; },
    },
    {
      def: {
        name: `${prefix}_propose_changes`,
        description: 'Open a pull request with file changes. Never edits main directly; Vercel builds a preview. For a file that already exists send edits (exact find/replace); send content only for a new file. Tell the user to review the preview before publishing.',
        parameters: obj({
          ...repoProp, title: S('Short PR title'), summary: S('What changed and why'),
          files: {
            type: 'array', description: 'Files to change',
            items: obj({
              path: S('File path'),
              edits: { type: 'array', description: 'For an existing file: replacements applied in order', items: obj({ find: S('Exact text to replace, copied from the file. Must occur exactly once.'), replace: S('New text') }, ['find', 'replace']) },
              content: S('For a NEW file only: its complete content'),
              delete: { type: 'boolean', description: 'true to delete the file. Only when the user asked for it.' },
            }, ['path']),
          },
        }, ['title', 'files']),
      },
      needs,
      run: async (a, u) => {
        const sc = scopeFor(u, scope);
        const { repo, branch } = await repoFor(sc, a.repo);
        const files = (Array.isArray(a.files) ? a.files : []) as FileEdit[];
        if (!files.length) throw new Error('No files given');
        if (files.some((f) => /(^|\/)\.env|secrets?|\.pem$/i.test(f.path))) throw new Error('Refusing to write secret/env files.');
        const title = String(a.title);
        const changes = await resolveEdits(files, async (path) => { try { return (await gh.readFile(sc, repo, branch, path)).content; } catch (e) { if (/^404 /.test(errMsg(e))) return null; throw e; } });
        const pr = await gh.proposeChanges(sc, repo, branch, title, str(a.summary) ?? '', changes);
        const id = await savePr(sc, repo, pr, title, str(a.summary) ?? '', u);
        return { change_request: id, pr_url: pr.url, note: 'PR opened. Preview builds on Vercel in ~1 minute — use *_check_preview, then ask the owner to Publish.' };
      },
    },
    {
      def: { name: `${prefix}_check_preview`, description: 'Get the Vercel preview URL/state for an open change request.', parameters: obj({ change_request: S('Change request id') }, ['change_request']) },
      needs,
      run: async (a, u) => {
        const [cr] = await sql`select * from change_requests where id = ${String(a.change_request)} and scope = ${scope}`;
        if (!cr) throw new Error('Change request not found');
        scopeFor(u, scope);
        const p = await gh.previewUrl(scope, cr.repo, cr.head_sha);
        if (p.url) await sql`update change_requests set preview_url = ${p.url} where id = ${cr.id}`;
        return p;
      },
    },
    {
      def: { name: `${prefix}_publish`, description: 'Merge an open change request into main (goes live via Vercel). ONLY after the user explicitly says to publish.', parameters: obj({ change_request: S('Change request id'), user_confirmed: { type: 'boolean', description: 'true only if the user explicitly confirmed publishing in this conversation' } }, ['change_request', 'user_confirmed']) },
      needs,
      run: async (a, u) => {
        if (a.user_confirmed !== true) throw new Error('Publishing needs explicit user confirmation. Ask the user first.');
        scopeFor(u, scope);
        const [cr] = await sql`select * from change_requests where id = ${String(a.change_request)} and scope = ${scope} and status = 'open'`;
        if (!cr) throw new Error('No open change request with that id');
        const r = await gh.mergePr(scope, cr.repo, cr.pr_number);
        await sql`update change_requests set status = 'merged' where id = ${cr.id}`;
        await logActivity(agentActor('builder'), `published PR #${cr.pr_number}`, 'change_request', cr.id, { by: u.name });
        return { merged: r.merged };
      },
    },
    {
      def: { name: `${prefix}_revert`, description: 'Open a revert PR for a merged change request (undo the last change).', parameters: obj({ change_request: S('Merged change request id') }, ['change_request']) },
      needs,
      run: async (a, u) => {
        const sc = scopeFor(u, scope);
        const [cr] = await sql`select * from change_requests where id = ${String(a.change_request)} and scope = ${scope} and status = 'merged'`;
        if (!cr) throw new Error('No merged change request with that id');
        const pr = await gh.revertPr(sc, cr.repo, (await getSettings()).site.branch || 'main', cr.pr_number);
        const id = await savePr(sc, cr.repo, pr, `Revert: ${cr.title}`, `Reverts PR #${cr.pr_number}`, u, cr.id);
        await sql`update change_requests set status = 'reverted' where id = ${cr.id}`;
        return { change_request: id, pr_url: pr.url };
      },
    },
  ];
};

export const TOOLS: Tool[] = [
  {
    def: { name: 'crm_overview', description: 'Funnel numbers (leads → demos → sent → replies → meetings → deposits), pending approvals and recent runs.', parameters: obj({}) },
    needs: ['leads', 'view'],
    run: async () => {
      const [pend] = await sql`select count(*)::int n from messages where status = 'draft' and direction = 'out'`;
      const [today] = await sql`select count(*)::int n from companies where created_at > now() - interval '24 hours'`;
      const [due] = await sql`select count(*)::int n from messages where status = 'approved' and direction = 'out' and (sent_at is null)`;
      return { funnel: await funnel(), pending_approvals: pend.n, approved_waiting_to_send: due.n, new_leads_24h: today.n };
    },
  },
  {
    def: { name: 'search_leads', description: 'Search leads by name/industry/city and/or status.', parameters: obj({ query: S('Text to match'), status: S('Lead status'), limit: { type: 'number' } }) },
    needs: ['leads', 'view'],
    run: async (a, u) => {
      const q = '%' + (str(a.query) ?? '') + '%';
      const st = str(a.status) ?? null;
      const rows = await sql`select * from companies where (name ilike ${q} or industry ilike ${q} or city ilike ${q} or instagram ilike ${q})
        and (${st}::text is null or status = ${st}) and (${u.role !== 'client_builder'} or assigned_to = ${u.id}) order by score desc, created_at desc limit ${Math.min(num(a.limit, 10), 25)}`;
      return rows.map(brief);
    },
  },
  {
    def: { name: 'get_lead', description: 'Full details for one lead (contacts, demo, last messages).', parameters: obj({ lead: S('Lead id or business name') }, ['lead']) },
    needs: ['leads', 'view'],
    run: async (a, u) => {
      const c = await findLead(u, a.lead);
      const contacts = await sql`select name, email, phone, role from contacts where company_id = ${c.id}`;
      const demo = await sql`select slug, views from demos where company_id = ${c.id} order by created_at desc limit 1`;
      const msgs = await sql`select channel, direction, step, status, left(body, 160) body from messages where company_id = ${c.id} order by created_at desc limit 5`;
      return { ...brief(c), notes: c.notes, contacts, demo: demo[0] ?? null, messages: msgs };
    },
  },
  {
    def: { name: 'add_lead', description: 'Add a lead manually.', parameters: obj({ name: S('Business name'), industry: S('Category'), city: S('City'), country: S('Country code, e.g. EG'), phone: S('Phone'), instagram: S('Instagram handle'), email: S('Email') }, ['name']) },
    needs: ['leads', 'edit'],
    run: async (a, u) => {
      const r = await upsertLead({ name: String(a.name), industry: str(a.industry), city: str(a.city), country: str(a.country), phone: str(a.phone), instagram: str(a.instagram), email: str(a.email), source: 'manual' });
      await logActivity({ type: 'agent', name: u.name + ' via Seifo' }, 'added lead', 'company', r.id);
      if (r.created) await notify({ kind: 'lead', title: `New lead: ${String(a.name)}`, body: `Added by ${u.name} through Seifo`, href: `/leads/${r.id}` });
      return r;
    },
  },
  {
    def: { name: 'update_lead', description: 'Update a lead status, notes or channel. Leads are never deleted — use status "lost" instead.', parameters: obj({ lead: S('Lead id or name'), status: S('new|researched|demo_ready|contacted|followup_1|followup_2|replied|meeting_booked|meeting_confirmed|deposit_paid|in_progress|delivered|paid_full|lost|unsubscribed'), notes: S('Append a note'), channel: S('email|instagram|whatsapp') }, ['lead']) },
    needs: ['leads', 'edit'],
    run: async (a, u) => {
      const c = await findLead(u, a.lead);
      const st = str(a.status);
      if (st && !['new', 'researched', 'demo_ready', 'contacted', 'followup_1', 'followup_2', 'replied', 'meeting_booked', 'meeting_confirmed', 'deposit_paid', 'in_progress', 'delivered', 'paid_full', 'lost', 'unsubscribed'].includes(st)) throw new Error('Invalid status');
      const note = str(a.notes);
      await sql`update companies set status = coalesce(${st ?? null}, status), channel_pref = coalesce(${str(a.channel) ?? null}, channel_pref),
        notes = case when ${note ?? null}::text is null then notes else coalesce(notes || E'\n', '') || ${note ?? ''} end, updated_at = now() where id = ${c.id}`;
      await logActivity({ type: 'agent', name: u.name + ' via Seifo' }, `updated lead${st ? ' → ' + st : ''}`, 'company', c.id);
      return { ok: true, lead: c.name };
    },
  },
  {
    def: { name: 'run_lead_research', description: 'Start a lead-finding run. mode "email" = Google Business Profiles with NO website (email/WhatsApp); "instagram" = Instagram business accounts with no real website (DMs); "linkedin" = LinkedIn company pages with no website (LinkedIn messages). query may list several kinds of business separated by commas. Async: call sync_research later.', parameters: obj({ mode: S('email | instagram | linkedin'), study_and_write: { type: 'boolean', description: 'Also study each new lead and draft its messages (default true)' }, query: S('e.g. dental clinic'), location: S('e.g. Alexandria, Egypt'), max: { type: 'number', description: 'max results (default 20, cap 100)' } }, ['mode', 'query', 'location']) },
    needs: ['agents', 'edit'],
    run: async (a, u) => {
      const mode = a.mode === 'instagram' || a.mode === 'linkedin' ? a.mode : 'email';
      return startResearch({ mode, query: String(a.query), location: String(a.location), max: num(a.max, 20), write: a.study_and_write !== false }, { type: 'agent', name: u.name + ' via Seifo' });
    },
  },
  { def: { name: 'study_lead', description: 'Study one lead from its public facts: what it does, strengths, what is missing, and an opening line.', parameters: obj({ lead: S('Lead id or name') }, ['lead']) }, needs: ['leads', 'edit'], run: async (a, u) => studyLead((await findLead(u, a.lead)).id as string, true) },
  { def: { name: 'sync_research', description: 'Pull finished lead-research runs into the CRM.', parameters: obj({}) }, needs: ['agents', 'edit'], run: async () => syncAllRunning() },
  {
    def: { name: 'create_demo', description: 'Build (or rebuild) the demo website for a lead. Returns the public demo URL.', parameters: obj({ lead: S('Lead id or name'), rebuild: { type: 'boolean' } }, ['lead']) },
    needs: ['demos', 'edit'],
    run: async (a, u) => {
      const c = await findLead(u, a.lead);
      const d = await ensureDemo(c.id, { type: 'agent', name: u.name + ' via Seifo' }, a.rebuild === true);
      return { slug: d.slug, url: `${publicUrl()}/demo/${d.slug}`, created: d.created };
    },
  },
  {
    def: { name: 'build_demo_with_claude_code', description: 'Have Claude Code on this computer hand-build (or change) the demo website of a lead. Takes a few minutes; progress is on the Builder page.', parameters: obj({ lead: S('Lead id or name'), wishes: S('Style or changes the owner asked for (optional)') }, ['lead']) },
    needs: ['demos', 'full'],
    run: async (a, u) => ({ build: await buildLeadDemo((await findLead(u, a.lead)).id as string, str(a.wishes) ?? '', CODE_DEFAULT, { type: 'agent', name: u.name + ' via Seifo' }), note: 'Started. It runs in the background.' }),
  },
  {
    def: { name: 'build_site_with_claude_code', description: 'Have Claude Code on this computer build a new website in the Seifo Sites folder. Takes a few minutes; progress is on the Builder page.', parameters: obj({ name: S('Site name'), brief: S('Everything the owner said about it') }, ['name', 'brief']) },
    needs: ['demos', 'full'],
    run: async (a, u) => ({ build: await buildSite(String(a.name), String(a.brief), CODE_DEFAULT, { type: 'agent', name: u.name + ' via Seifo' }), note: 'Started. It runs in the background.' }),
  },
  {
    def: { name: 'save_google_doc', description: 'Save a note, plan or text as a new Google Doc in the owner\'s Drive.', parameters: obj({ title: S('Title'), text: S('Full text') }, ['title', 'text']) },
    needs: ['team', 'full'],
    run: async (a) => ({ url: await google.createDoc(String(a.title), String(a.text)) }),
  },
  {
    def: { name: 'post_to_linkedin', description: 'Publish a public text post on the owner\'s own LinkedIn profile. Only when the owner asked to post it; the CRM shows Confirm.', parameters: obj({ text: S('Full post text, max 3000 characters'), user_confirmed: { type: 'boolean' } }, ['text']) },
    needs: ['team', 'full'],
    run: async (a, u) => { if (a.user_confirmed !== true) throw new Error('Needs explicit user confirmation. Ask first.'); const r = await publishLinkedIn(String(a.text)); await logActivity({ type: 'agent', name: u.name + ' via Seifo' }, 'posted on LinkedIn', 'post'); return r; },
  },
  {
    def: { name: 'draft_outreach', description: 'Draft the outreach sequence (cold email day 0/3/7, or Instagram/WhatsApp DM) for a lead. Creates drafts only — nothing is sent.', parameters: obj({ lead: S('Lead id or name') }, ['lead']) },
    needs: ['messages', 'edit'],
    run: async (a, u) => { const c = await findLead(u, a.lead); return createDrafts(c.id, { type: 'agent', name: u.name + ' via Seifo' }); },
  },
  {
    def: { name: 'list_pending_approvals', description: 'Drafts waiting for approval.', parameters: obj({ limit: { type: 'number' } }) },
    needs: ['messages', 'view'],
    run: async (a) => sql`select m.id, c.name business, m.channel, m.step, left(m.body, 140) preview from messages m join companies c on c.id = m.company_id where m.status = 'draft' and m.direction = 'out' order by m.created_at desc limit ${Math.min(num(a.limit, 10), 25)}`,
  },
  {
    def: { name: 'approve_outreach', description: 'Approve drafts so they can go out. Approve one message (message_id) or a whole lead sequence (lead). Only after the user said to approve.', parameters: obj({ message_id: S('Message id'), lead: S('Lead id or name'), user_confirmed: { type: 'boolean' } }, ['user_confirmed']) },
    needs: ['messages', 'edit'],
    run: async (a, u) => {
      if (a.user_confirmed !== true) throw new Error('Needs explicit user confirmation. Ask first.');
      const actor = { type: 'agent' as const, name: u.name + ' via Seifo' };
      if (str(a.message_id)) await approveMessage(String(a.message_id), actor);
      else { const c = await findLead(u, a.lead); await approveForCompany(c.id, actor); }
      return { ok: true };
    },
  },
  {
    def: { name: 'send_due_emails', description: 'Send approved emails that are due now (respects the daily cap, unsubscribes and replies). Only after the user explicitly asked to send.', parameters: obj({ user_confirmed: { type: 'boolean' } }, ['user_confirmed']) },
    needs: ['messages', 'edit'],
    run: async (a, u) => { if (a.user_confirmed !== true) throw new Error('Needs explicit user confirmation. Ask first.'); return sendDueEmails({ type: 'agent', name: u.name + ' via Seifo' }); },
  },
  {
    def: { name: 'log_payment', description: 'Log a payment (deposit/balance) for a lead.', parameters: obj({ lead: S('Lead id or name'), amount: { type: 'number' }, kind: S('deposit|balance|other'), currency: S('EGP default') }, ['lead', 'amount']) },
    needs: ['money', 'edit'],
    run: async (a, u) => {
      const c = await findLead(u, a.lead);
      const kind = ['deposit', 'balance', 'other'].includes(String(a.kind)) ? String(a.kind) : 'deposit';
      await sql`insert into payments (company_id, kind, amount, currency, logged_by) values (${c.id}, ${kind}, ${num(a.amount, 0)}, ${str(a.currency) ?? 'EGP'}, ${u.name})`;
      if (kind === 'deposit') await sql`update companies set status = 'deposit_paid', updated_at = now() where id = ${c.id} and status in ('replied','meeting_booked','meeting_confirmed')`;
      if (kind === 'balance') await sql`update companies set status = 'paid_full', updated_at = now() where id = ${c.id}`;
      await logActivity({ type: 'agent', name: u.name + ' via Seifo' }, `logged ${kind} ${a.amount}`, 'company', c.id);
      if (kind !== 'other') await markClient(c.id);
      return { ok: true };
    },
  },
  {
    def: { name: 'add_expense', description: 'Write down money the owner spent. Set project_cost to true only when it was paid to deliver a client project (freelancer, theme or app for a client).', parameters: obj({ title: S('What it was for'), amount: { type: 'number' }, currency: S('EGP default. EGP, USD, EUR, SAR, AED or USDT'), category: S(`One of: ${CATEGORIES.map((c) => c.name).join(', ')}. Or your own word`), project_cost: { type: 'boolean' }, date: S('YYYY-MM-DD. Default today') }, ['title', 'amount']) },
    needs: ['money', 'full'],
    run: async (a, u) => {
      const amount = Number(a.amount), currency = (str(a.currency) ?? 'EGP').toUpperCase(), date = str(a.date);
      if (!(amount > 0) || amount > 1e9) throw new Error('Give an amount above zero');
      if (!['EGP', 'USD', 'EUR', 'SAR', 'AED', 'USDT'].includes(currency)) throw new Error('Unknown currency');
      if (date && !(/^\d{4}-\d{2}-\d{2}$/.test(date) && Date.parse(date))) throw new Error('Give the date as YYYY-MM-DD');
      const category = cleanCategory(str(a.category) ?? null), direct = typeof a.project_cost === 'boolean' ? a.project_cost : !!CATEGORIES.find((c) => c.name === category)?.direct;
      await sql`insert into expenses (title, category, amount, currency, direct, spent_at, logged_by) values (${String(a.title).slice(0, 200)}, ${category}, ${amount}, ${currency}, ${direct}, ${date ? new Date(`${date}T12:00:00Z`) : new Date()}, ${u.name})`;
      await logActivity({ type: 'agent', name: u.name + ' via Seifo' }, `logged expense: ${a.title}`, 'expense');
      return { ok: true, category, kind: direct ? 'project cost' : 'running cost' };
    },
  },
  {
    def: { name: 'money_arrived', description: 'Money that reached the owner and is not added to the payments yet: crypto transfers, and Vodafone Cash, InstaPay, Telda or bank messages from the phone. The owner adds it in Finances.', parameters: obj({}) },
    needs: ['money', 'full'],
    run: async () => { const { problems } = await syncWallets(true); return { problems, arrived: (await waiting()).map((m) => ({ amount: Number(m.amount), currency: m.currency, via: m.source, from: m.sender, at: m.arrived_at, fits_payment_link: m.request_title })) }; },
  },
  {
    def: { name: 'find_emails', description: 'Find the work email of the owner or manager of a lead that has a website, with Apollo or Hunter. Uses the credits of that account.', parameters: obj({ lead: S('Lead name or id') }, ['lead']) },
    needs: ['leads', 'edit'],
    run: async (a, u) => { const c = await findLead(u, a.lead), added = await findEmails(c.id); return { lead: c.name, added }; },
  },
  {
    def: { name: 'get_profit', description: 'Money in, project costs, gross profit, running costs and net profit for a month, a year or all time, per currency. "total" joins the currencies in EGP with the rates the owner typed; it is null when a rate is missing.', parameters: obj({ period: S('2026-12, 2026 or all. Default this month') }) },
    needs: ['money', 'full'],
    run: async (a) => profit(str(a.period) || undefined),
  },
  {
    def: { name: 'write_proposal', description: 'Write an Upwork/Fiverr proposal from pasted job text. Draft only — it is never submitted automatically.', parameters: obj({ platform: S('upwork|fiverr'), job_text: S('The job post text'), screening_questions: S('Optional'), budget: S('Optional') }, ['job_text']) },
    needs: ['proposals', 'edit'],
    run: async (a, u) => writeProposal({ platform: a.platform === 'fiverr' ? 'fiverr' : 'upwork', jobText: String(a.job_text), questions: str(a.screening_questions), budget: str(a.budget) }, { type: 'agent', name: u.name + ' via Seifo' }),
  },
  {
    def: { name: 'generate_content', description: 'Create a content idea with captions per platform (saved to the content calendar as "written", needs approval).', parameters: obj({ idea: S('What the post is about'), type: S('post|carousel|story|reel'), platforms: { type: 'array', items: { type: 'string' } } }, ['idea']) },
    needs: ['content', 'edit'],
    run: async (a, u) => {
      const type = ['post', 'carousel', 'story', 'reel'].includes(String(a.type)) ? String(a.type) : 'post';
      const platforms = Array.isArray(a.platforms) && a.platforms.length ? (a.platforms as string[]) : ['instagram'];
      const g = await generateCaptions(String(a.idea), type, platforms);
      const [r] = await sql`insert into posts (type, idea, captions, script, platforms, status, created_by) values (${type}, ${String(a.idea)}, ${sql.json(g.captions as never)}, ${g.script}, ${platforms}, 'written', ${u.name}) returning id`;
      return { id: r.id, captions: g.captions };
    },
  },
  {
    def: { name: 'list_clients', description: 'Your clients (people who paid or that you marked as clients) with what they paid and their open projects.', parameters: obj({}) },
    needs: ['money', 'edit'],
    run: async () => sql`select c.id, c.name, c.status, c.phone, (select coalesce(json_agg(json_build_object('amount', x.amount, 'currency', x.currency)), '[]') from (select sum(amount) amount, currency from payments where company_id = c.id group by currency) x) paid, (select count(*)::int from client_projects p where p.company_id = c.id and not p.handed_over) open_projects from companies c where ${isClient()} order by c.updated_at desc limit 50`,
  },
  {
    def: { name: 'add_client', description: 'Add a client, or mark an existing lead as a client.', parameters: obj({ name: S('Client or business name'), phone: S('Phone'), email: S('Email'), instagram: S('Instagram handle'), industry: S('Category'), city: S('City') }, ['name']) },
    needs: ['leads', 'edit'],
    run: async (a, u) => {
      const r = await upsertLead({ name: String(a.name), industry: str(a.industry), city: str(a.city), phone: str(a.phone), instagram: str(a.instagram), email: str(a.email), source: 'manual' });
      await markClient(r.id);
      await logActivity({ type: 'agent', name: u.name + ' via Seifo' }, 'added client', 'company', r.id);
      return r;
    },
  },
  {
    def: { name: 'add_followup', description: 'Plan a follow-up reminder. Time is Cairo local time.', parameters: obj({ title: S('What to do'), due_at: S('YYYY-MM-DDTHH:MM, Cairo time'), lead: S('Lead or client id/name (optional)'), channel: S('call|whatsapp|email|instagram|meeting|other') }, ['title', 'due_at']) },
    needs: ['leads', 'edit'],
    run: async (a, u) => {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(a.due_at))) throw new Error('due_at must look like 2026-01-31T15:00');
      const c = str(a.lead) ? await findLead(u, a.lead) : null;
      const ch = ['call', 'whatsapp', 'email', 'instagram', 'meeting', 'other'].includes(String(a.channel)) ? String(a.channel) : 'call';
      const [r] = await sql`insert into followups (company_id, title, channel, due_at, created_by) values (${c?.id ?? null}, ${String(a.title)}, ${ch}, ${String(a.due_at)}::timestamp at time zone ${TZ}, ${u.name + ' via Seifo'}) returning id`;
      return { id: r.id };
    },
  },
  {
    def: { name: 'list_followups', description: 'Open follow-ups, most urgent first.', parameters: obj({}) },
    needs: ['leads', 'edit'],
    run: async () => sql`select f.id, f.title, f.channel, f.due_at, f.due_at < now() overdue, c.name from followups f left join companies c on c.id = f.company_id where f.done_at is null order by f.due_at limit 30`,
  },
  {
    def: { name: 'complete_followup', description: 'Mark a follow-up as done.', parameters: obj({ id: S('Follow-up id') }, ['id']) },
    needs: ['leads', 'edit'],
    run: async (a) => { const r = await sql`update followups set done_at = now() where id = ${String(a.id)} and done_at is null returning title`; if (!r.length) throw new Error('No open follow-up with that id'); return { done: r[0].title }; },
  },
  {
    def: { name: 'create_meeting', description: 'Book a meeting. With Google connected it creates the calendar event and a Google Meet link and emails the invite to the guest.', parameters: obj({ title: S('Meeting title'), at: S('YYYY-MM-DDTHH:MM, Cairo time'), minutes: { type: 'number', description: 'Length, default 30' }, lead: S('Lead or client id/name (optional)'), guest_email: S('Guest email (optional)'), notes: S('Agenda') }, ['title', 'at']) },
    needs: ['messages', 'edit'],
    run: async (a, u) => {
      const c = str(a.lead) ? await findLead(u, a.lead) : null;
      const on = (await google.googleStatus()).connected;
      return createMeeting({ companyId: (c?.id as string) ?? null, title: String(a.title), at: String(a.at), minutes: num(a.minutes, 30), guest: str(a.guest_email), notes: str(a.notes), meet: on, invite: on }, { type: 'agent', name: u.name + ' via Seifo' });
    },
  },
  { def: { name: 'sync_social', description: 'Pull the latest Instagram/Facebook/TikTok numbers into analytics.', parameters: obj({}) }, needs: ['analytics', 'view'], run: async (_a, u) => syncSocial({ type: 'agent', name: u.name + ' via Seifo' }) },
  {
    def: { name: 'list_change_requests', description: 'Recent site/client code changes (pull requests) with their ids, status and preview links. Use it to find the id for check_preview, publish or revert.', parameters: obj({}) },
    needs: ['demos', 'edit'],
    run: async (_a, u) => sql`select id, scope, repo, pr_number, pr_url, title, status, preview_url, created_at from change_requests where ${can(u.role, 'site', 'edit')} or scope = 'clients' order by created_at desc limit 10`,
  },
  { def: { name: 'weekly_report', description: 'Weekly business report in Egyptian Arabic.', parameters: obj({}) }, needs: ['analytics', 'view'], run: async () => ({ report: await weeklyReport() }) },
  ...codeTools('hq'),
  ...codeTools('clients'),
  {
    def: {
      name: 'create_client_project',
      description: 'On "deposit paid": create the client repo from the template (in the CLIENTS GitHub org), a Vercel project and a Drive folder, and save the links on the lead. Uses the clients-org token only.',
      parameters: obj({ lead: S('Lead id or name'), project_name: S('Repo/project name (kebab-case)') }, ['lead']),
    },
    needs: ['demos', 'edit'],
    run: async (a, u) => {
      const c = await findLead(u, a.lead);
      const s = await getSettings();
      if (!s.clients.org || !s.clients.templateRepo) throw new Error('Set the clients org and template repo in Settings → Site first.');
      const name = (str(a.project_name) ?? c.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'client-site';
      const created: Record<string, unknown> = {};
      const repo = await gh.createFromTemplate('clients', s.clients.templateRepo, s.clients.org, name, true);
      created.repo = repo.full_name; created.repo_url = repo.html_url;
      const [demo] = await sql`select slug, config from demos where company_id = ${c.id} order by created_at desc limit 1`;
      if (demo) await gh.putFile('clients', repo.full_name, repo.default_branch, 'site.config.json', JSON.stringify(demo.config, null, 2), 'Add demo config from CRM').catch((e) => { created.config_error = errMsg(e); });
      let vercelUrl: string | null = null, vercelName: string | null = null;
      if (vercelReady()) {
        try { const v = await vercel.createProject(name, repo.full_name); vercelUrl = v.url; vercelName = v.name; } catch (e) { created.vercel_error = errMsg(e); }
      } else created.vercel_error = 'Vercel is not connected';
      let folder: string | null = null;
      try { if ((await google.googleStatus()).connected) folder = (await google.createDriveFolder(`${c.name} — client files`)).webViewLink; } catch (e) { created.drive_error = errMsg(e); }
      const [p] = await sql`insert into client_projects (company_id, name, repo, repo_url, vercel_project, vercel_url, drive_folder_url, created_by)
        values (${c.id}, ${c.name}, ${repo.full_name}, ${repo.html_url}, ${vercelName}, ${vercelUrl}, ${folder}, ${u.name}) returning id`;
      await sql`update companies set status = 'in_progress', updated_at = now() where id = ${c.id} and status in ('deposit_paid','meeting_confirmed','meeting_booked')`;
      await logActivity(agentActor('builder'), `created client project ${repo.full_name}`, 'client_project', p.id, { by: u.name });
      return { project: p.id, ...created, vercel_url: vercelUrl, drive_folder: folder };
    },
  },
  // ── Content agent: videos on this computer and the owner's accounts ──
  {
    def: { name: 'find_video', description: 'Find the owner\'s videos on this computer (Downloads, Desktop, Videos…), newest first. Empty name = the latest ones.', parameters: obj({ name: S('Words from the file name') }) },
    needs: ['team', 'full'],
    run: async (a) => findVideos(str(a.name) ?? '', 10).map((v) => ({ name: v.name, path: v.path, mb: Math.round(v.size / 1e5) / 10, modified: v.modified })),
  },
  {
    def: { name: 'analyze_video', description: 'Watch a video from this computer and judge it: hook, problems with times, fixes, captions, best platform. Give its name or path. The first call starts the work (a minute or two, a notification says when it is ready); calling it again returns the result.', parameters: obj({ video: S('File name or path'), again: { type: 'boolean', description: 'true = analyze again after an edit' } }, ['video']) },
    needs: ['team', 'full'],
    run: async (a, u) => {
      const [old] = a.again === true ? [] : await sql`select name, analysis, facts from videos where status = 'done' and (name ilike ${'%' + String(a.video).replace(/^.*[\\/]/, '').replace(/[%_\\]/g, '\\$&') + '%'}) order by updated_at desc limit 1`;
      if (old) return { video: old.name, facts: old.facts, ...(old.analysis as Analysis) };
      const v = await analyzeVideo(String(a.video), { type: 'agent', name: u.name + ' via Seifo' });
      return { video: v.name, status: 'started', note: 'Tell the owner it is being watched now and that a notification comes when it is ready.' };
    },
  },
  {
    def: { name: 'publish_video', description: 'Publish a video from this computer on the owner\'s connected accounts. The CRM shows Confirm first. TikTok receives it as a draft in the TikTok inbox.', parameters: obj({ video: S('File name or path'), platforms: { type: 'array', items: { type: 'string', enum: ['instagram', 'facebook', 'tiktok', 'youtube'] } }, caption: S('Optional. Empty = the caption written during the analysis'), user_confirmed: { type: 'boolean' } }, ['video', 'platforms']) },
    needs: ['team', 'full'],
    run: async (a, u) => {
      if (a.user_confirmed !== true) throw new Error('Needs explicit user confirmation. Ask first.');
      const path = pickVideo(String(a.video));
      const [v] = await sql`insert into videos (name, path, status, created_by) values (${basename(path)}, ${path}, 'done', ${u.name}) on conflict (path) do update set updated_at = videos.updated_at returning id`;
      const id = await postFromVideo(v.id, (a.platforms as unknown[]).map(String), u.name, 'approved');
      const cap = str(a.caption);
      if (cap) await sql`update posts set captions = (select jsonb_object_agg(p, ${cap}::text) from unnest(platforms) p) where id = ${id}`;
      return publishPost(id, { type: 'agent', name: u.name + ' via Seifo' });
    },
  },
  {
    def: { name: 'analyze_my_accounts', description: 'Read the latest posts on the owner\'s Instagram, Facebook, TikTok and YouTube and report what works: typical results, best post, best day, hour and length, and what to post next.', parameters: obj({}) },
    needs: ['content', 'full'],
    run: async () => socialReport(),
  },
  {
    def: { name: 'affiliate_earnings', description: 'Commissions from impact.com: totals per state (pending, approved, reversed) and currency, and the latest ones. Never add different currencies together.', parameters: obj({ days: { type: 'number', description: 'How many days back, 1 to 365. Default 90' } }) },
    needs: ['team', 'full'],
    run: async (a) => impact.earnings(Math.min(365, Math.max(1, Math.round(Number(a.days) || 90)))),
  },
  {
    def: { name: 'affiliate_link', description: "The owner's own impact.com tracking link for a program they joined, for example Shopify. Put it in posts and tell readers it is an affiliate link.", parameters: obj({ program: S('Program or brand name'), page: S('Optional: full address of the page the link should open') }, ['program']) },
    needs: ['team', 'full'],
    run: async (a) => impact.trackingLink(String(a.program), a.page ? String(a.page) : undefined),
  },
  {
    def: { name: 'get_news', description: 'Everything new in the CRM since yesterday, and what needs the owner today: access requests, leads, clients, replies, finished agent work, payments, meetings, follow-ups. Use it when the user asks for the news or what is new.', parameters: obj({}) },
    needs: ['team', 'full'],
    run: async (_a, u) => news(u.name, 'ar-EG'),
  },
  {
    def: { name: 'call_me', description: "Place a phone call to the owner's phone with a spoken message (e.g. a daily brief). Costs money per minute; only when the owner asks.", parameters: obj({ message: S('What to tell the owner') }, ['message']) },
    needs: ['site', 'full'],
    run: async (a, u) => {
      const s = await getSettings();
      const r = await callOwner(s.voice.phone, `You are Seifo, Seif's assistant. Deliver this briefing in Egyptian Arabic, then answer short questions: ${String(a.message)}`, 'أهلاً سيف، معاك سيفو.');
      await logActivity(agentActor('voice'), 'placed phone call to owner', 'voice', undefined, { by: u.name });
      return r;
    },
  },
  // ── The owner's computer (only when the CRM runs on it) ──
  ...([
    ['computer_open_app', 'Open an app on the owner\'s computer by its name (Chrome, VS Code, Spotify, Notepad…).', { app: S('App name') }, async (a) => pc.openApp(String(a.app))],
    ['computer_open_website', 'Open a web page in the owner\'s browser.', { url: S('Address') }, async (a) => pc.openSite(String(a.url))],
    ['computer_find_files', 'Find files and folders by name in Desktop, Documents, Downloads, Pictures, Videos and Seifo Sites. Returns paths only.', { query: S('Words in the name') }, async (a) => pc.findFiles(String(a.query))],
    ['computer_open_file', 'Open a file or folder. Use a path from computer_find_files.', { path: S('Full path') }, async (a) => pc.openPath(String(a.path))],
    ['computer_control', 'Volume, music and screen lock.', { action: S('volume_up | volume_down | mute | play_pause | next | previous | lock') }, async (a) => pc.control(String(a.action))],
    ['computer_task', 'Give Claude Code a task inside one folder: write, read or edit files there. It cannot run programs or delete.', { folder: S('Full path of the folder'), task: S('What to do') }, async (a, u) => ({ build: await folderTask(String(a.folder), String(a.task), CODE_DEFAULT, { type: 'agent', name: u.name + ' via Seifo' }), note: 'Started. Progress is on the Builder page.' })],
  ] as [string, string, Record<string, unknown>, Tool['run']][]).map(([name, description, props, run]): Tool => ({
    def: { name, description, parameters: obj(props, Object.keys(props)) }, needs: ['team', 'full'],
    run: async (a, u) => { await pc.assertComputer(); const r = await run(a, u); await logActivity(agentActor('computer'), `${name.replace('computer_', '').replace(/_/g, ' ')}: ${String(Object.values(a)[0] ?? '').slice(0, 120)}`, 'computer', undefined, { by: u.name }); return r; },
  })),
];

/** Tools that send, publish, spend or merge. The chat agent can only *ask* for them; a person presses Confirm. */
const CONFIRM: Record<string, string> = {
  approve_outreach: 'Approve these messages for sending', send_due_emails: 'Send the approved emails now',
  site_publish: 'Publish this change to your live site', client_publish: 'Publish this change to the client site',
  post_to_linkedin: 'Publish this on your LinkedIn profile', publish_video: 'Publish this video on your accounts',
  create_client_project: 'Create the client repo and Vercel project', call_me: 'Place a paid phone call to your number',
  computer_open_file: 'Open this on your computer', computer_task: 'Let Claude Code work in this folder', computer_open_website: 'Open this page',
  create_meeting: 'Book this meeting (the guest gets an email if Google is connected)',
};
export const confirmLabel = (name: string, args: Record<string, unknown> = {}): string | null =>
  name === 'computer_open_website' && pc.isKnownSite(String(args.url ?? '')) ? null : CONFIRM[name] ?? null;

/** Checks the model's arguments against the tool's own schema before anything runs. */
export function badArgs(def: ToolDef, args: Record<string, unknown>): string | null {
  const p = def.parameters as { properties: Record<string, { type?: string }>; required?: string[] };
  for (const k of p.required ?? []) if (args[k] === undefined || args[k] === null || args[k] === '') return `Missing "${k}"`;
  for (const [k, v] of Object.entries(args)) {
    const want = p.properties[k]?.type;
    if (!want || v === null || v === undefined) continue;
    const got = Array.isArray(v) ? 'array' : typeof v;
    if (got !== want) return `"${k}" must be ${want}, got ${got}`;
  }
  return null;
}

export const toolsFor = (role: Role) => TOOLS.filter((t) => can(role, t.needs[0], t.needs[1]) && (isLocal() || !/^computer_|_with_claude_code$|^(find|analyze|publish)_video$/.test(t.def.name)));

export async function runTool(name: string, args: Record<string, unknown>, u: ToolUser): Promise<{ ok: boolean; result: unknown }> {
  const t = TOOLS.find((x) => x.def.name === name);
  if (!t) return { ok: false, result: `Unknown tool ${name}` };
  if (!can(u.role, t.needs[0], t.needs[1])) return { ok: false, result: `Forbidden: role ${u.role} cannot use ${name}` };
  const bad = badArgs(t.def, args);
  if (bad) return { ok: false, result: `${name}: ${bad}` };
  try { return { ok: true, result: await t.run(args, u) }; } catch (e) { return { ok: false, result: errMsg(e) }; }
}
