'use server';
import { revalidatePath } from 'next/cache';
import { sql } from '@/lib/db';
import { requireAccess } from '@/lib/auth';
import { can, type Role } from '@/lib/rbac';
import { getSettings } from '@/lib/settings';
import { logActivity, userActor } from '@/lib/activity';
import { closeOrphans, stopBuild, testClaudeCode } from '@/lib/claude-code';
import { assertComputer, openPath } from '@/lib/computer';
import { buildLeadDemo, buildSite, editSite, type CodeOpts } from '@/lib/agents/sites';
import { studyLead } from '@/lib/agents/study';
import { findEmails } from '@/lib/agents/leads';
import { createSheet } from '@/lib/integrations/google';
import { safe } from './safe';

const opts = (fd: FormData): CodeOpts => ({ model: String(fd.get('model') ?? 'sonnet'), effort: String(fd.get('effort') ?? 'medium') });

const mayEdit = (role: Role, scope: string) => { if (scope !== 'clients' && !can(role, 'site', 'edit')) throw new Error('Only the owner can change these sites.'); };

/** Asks Claude Code to change a site that is on GitHub. It ends in a pull request. */
export async function editSiteAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('demos', 'full');
    await closeOrphans();
    const [scope, repo] = String(fd.get('repo') ?? '').split('|');
    if (scope !== 'hq' && scope !== 'clients') throw new Error('Pick a site');
    mayEdit(u.role, scope);
    if (scope === 'clients' && !(await sql`select 1 from client_projects where repo = ${repo ?? ''}`).length) throw new Error('That client project is not in the CRM');
    await editSite(repo ?? '', scope, String(fd.get('prompt') ?? ''), opts(fd), userActor(u));
    revalidatePath('/builder');
  }, 'Claude Code started');
}
export async function testBuilderAction() {
  return safe(async () => { await requireAccess('demos', 'full'); return testClaudeCode((await getSettings()).ai.codeOnKey); }, 'Claude Code works');
}

/** New site, or a change to an existing build when build_id is set. */
export async function buildSiteAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('demos', 'full');
    await closeOrphans();
    const [b] = await sql`select scope from builds where id = ${String(fd.get('build_id') ?? '') || null}`;
    if (b?.scope) mayEdit(u.role, b.scope);
    await buildSite(String(fd.get('name') ?? ''), String(fd.get('prompt') ?? ''), opts(fd), userActor(u), String(fd.get('build_id') ?? '') || null);
    revalidatePath('/builder');
  }, 'Claude Code started');
}
export async function buildLeadDemoAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('demos', 'full');
    await closeOrphans();
    const id = String(fd.get('company_id'));
    await buildLeadDemo(id, String(fd.get('prompt') ?? ''), opts(fd), userActor(u));
    revalidatePath(`/leads/${id}`);
  }, 'Claude Code started building the demo');
}
export async function stopBuildAction(id: string) {
  return safe(async () => { await requireAccess('demos', 'full'); stopBuild(id); await new Promise((r) => setTimeout(r, 600)); await closeOrphans(); revalidatePath('/builder'); }, 'Stopped');
}
export async function openFolderAction(id: string) {
  return safe(async () => {
    await requireAccess('team', 'full');
    await assertComputer();
    const [b] = await sql`select folder from builds where id = ${id}`;
    if (!b) throw new Error('Build not found');
    await openPath(b.folder);
  }, 'Folder opened');
}
export async function studyLeadAction(id: string) {
  return safe(async () => { await requireAccess('leads', 'edit'); await studyLead(id, true); revalidatePath(`/leads/${id}`); }, 'Studied');
}
export async function findEmailsAction(id: string) {
  return safe(async () => {
    await requireAccess('leads', 'edit');
    const n = await findEmails(id);
    if (!n) throw new Error('No new email was found for this lead');
    revalidatePath(`/leads/${id}`);
  }, 'Emails added');
}
export async function leadsToSheetAction() {
  return safe(async () => {
    const u = await requireAccess('leads', 'full');
    const rows = await sql`select c.name, c.industry, c.city, c.country, c.status, c.phone, (select email from contacts where company_id = c.id and email is not null limit 1) email, c.instagram, c.linkedin, c.facebook, c.maps_url, c.score, c.created_at from companies c order by c.created_at desc limit 5000`;
    const url = await createSheet(`Seifo CRM leads ${new Date().toISOString().slice(0, 10)}`, [['Name', 'Industry', 'City', 'Country', 'Stage', 'Phone', 'Email', 'Instagram', 'LinkedIn', 'Facebook', 'Google Maps', 'Score', 'Added'], ...rows.map((r) => [r.name, r.industry, r.city, r.country, r.status, r.phone, r.email, r.instagram, r.linkedin, r.facebook, r.maps_url, r.score, new Date(r.created_at).toISOString().slice(0, 10)])]);
    await logActivity(userActor(u), `exported ${rows.length} leads to Google Sheets`, 'company');
    return url;
  }, 'Sheet created in your Google Drive');
}
