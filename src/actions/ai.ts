'use server';
import { revalidatePath } from 'next/cache';
import { sql } from '@/lib/db';
import { requireAccess } from '@/lib/auth';
import { logActivity, userActor } from '@/lib/activity';
import { studyLead } from '@/lib/agents/study';
import { findEmails } from '@/lib/agents/leads';
import { createSheet } from '@/lib/integrations/google';
import { safe } from './safe';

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
