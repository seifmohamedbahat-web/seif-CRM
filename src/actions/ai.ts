'use server';
import { revalidatePath } from 'next/cache';
import { sql } from '@/lib/db';
import { requireAccess } from '@/lib/auth';
import { logActivity, userActor } from '@/lib/activity';
import { closeOrphans, stopBuild } from '@/lib/claude-code';
import { assertComputer, openPath } from '@/lib/computer';
import { buildLeadDemo, buildSite, type CodeOpts } from '@/lib/agents/sites';
import { studyLead } from '@/lib/agents/study';
import { findEmails } from '@/lib/agents/leads';
import { createSheet } from '@/lib/integrations/google';
import { safe } from './safe';

const opts = (fd: FormData): CodeOpts => ({ model: String(fd.get('model') ?? 'sonnet'), effort: String(fd.get('effort') ?? 'medium') });

/** New site, or a change to an existing build when build_id is set. */
export async function buildSiteAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('demos', 'full');
    await closeOrphans();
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
