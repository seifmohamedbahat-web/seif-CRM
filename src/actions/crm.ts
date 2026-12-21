'use server';
import { revalidatePath } from 'next/cache';
import { sql } from '@/lib/db';
import { requireAccess } from '@/lib/auth';
import { agentActor, logActivity, userActor } from '@/lib/activity';
import { safe } from './safe';
import { upsertLead, startResearch, syncRun, syncAllRunning } from '@/lib/agents/leads';
import { ensureDemo } from '@/lib/agents/demo';
import { approveForCompany, approveMessage, createDrafts, editMessage, handleInbound, markSentManually, rejectMessage, sendDueEmails, sendReplyNow } from '@/lib/agents/outreach';
import { writeProposal } from '@/lib/agents/proposals';
import { generateCaptions, publishPost } from '@/lib/agents/content';
import { syncSocial, weeklyReport } from '@/lib/agents/analytics';
import { runStage, type Stage } from '@/lib/agents/pipeline';
import { gmailRepliesFrom, googleStatus } from '@/lib/integrations/google';

const STATUSES = ['new', 'researched', 'demo_ready', 'contacted', 'followup_1', 'followup_2', 'replied', 'meeting_booked', 'meeting_confirmed', 'deposit_paid', 'in_progress', 'delivered', 'paid_full', 'lost', 'unsubscribed'];
const rv = (...p: string[]) => p.forEach((x) => revalidatePath(x));
const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

// ───── Leads ─────
export async function createLead(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('leads', 'edit');
    const name = s(fd.get('name'));
    if (!name) throw new Error('Business name is required');
    const r = await upsertLead({
      name, industry: s(fd.get('industry')), city: s(fd.get('city')), country: s(fd.get('country')), phone: s(fd.get('phone')),
      instagram: s(fd.get('instagram')), email: s(fd.get('email')), contactName: s(fd.get('contact')), website: s(fd.get('website')), source: 'manual',
    });
    await logActivity(userActor(u), 'added lead', 'company', r.id);
    rv('/leads', '/dashboard');
    return r;
  }, 'Lead added');
}

export async function setLeadStatus(id: string, status: string) {
  return safe(async () => {
    const u = await requireAccess('leads', 'edit');
    if (!STATUSES.includes(status)) throw new Error('Invalid status');
    await sql`update companies set status = ${status}, updated_at = now() where id = ${id}`;
    await logActivity(userActor(u), `status → ${status}`, 'company', id);
    rv('/leads', `/leads/${id}`, '/leads/pipeline', '/dashboard');
  });
}

export async function saveLeadNotes(id: string, notes: string, assignedTo: string | null) {
  return safe(async () => {
    const u = await requireAccess('leads', 'edit');
    await sql`update companies set notes = ${notes}, assigned_to = ${assignedTo}, updated_at = now() where id = ${id}`;
    await logActivity(userActor(u), 'updated notes', 'company', id);
    rv(`/leads/${id}`);
  }, 'Saved');
}

export async function importLeadsCsv(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('leads', 'edit');
    const f = fd.get('file');
    if (!(f instanceof File) || !f.size) throw new Error('Choose a CSV file');
    const text = (await f.text()).replace(/^﻿/, '');
    const rows = parseCsv(text);
    if (rows.length < 2) throw new Error('CSV needs a header row and at least one lead');
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (r: string[], ...names: string[]) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0 && r[i]?.trim()) return r[i].trim(); } return null; };
    let created = 0, updated = 0;
    for (const r of rows.slice(1)) {
      const name = col(r, 'name', 'business', 'company', 'title');
      if (!name) continue;
      const res = await upsertLead({ name, industry: col(r, 'industry', 'category'), city: col(r, 'city'), country: col(r, 'country'), phone: col(r, 'phone', 'mobile'), instagram: col(r, 'instagram', 'ig'), email: col(r, 'email'), website: col(r, 'website', 'site'), contactName: col(r, 'contact', 'owner'), source: 'csv' });
      res.created ? created++ : updated++;
    }
    await logActivity(userActor(u), `imported CSV: ${created} new, ${updated} existing`, 'company');
    rv('/leads', '/dashboard');
    return { created, updated };
  });
}

function parseCsv(t: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x.trim())) out.push(row); row = []; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); if (row.some((x) => x.trim())) out.push(row); }
  return out;
}

// ───── Agents ─────
export async function runResearchAction(mode: 'email' | 'instagram', query: string, location: string, max: number) {
  return safe(async () => {
    const u = await requireAccess('agents', 'edit');
    if (!query.trim() || !location.trim()) throw new Error('Enter what to search for and where.');
    const r = await startResearch({ mode, query: query.trim(), location: location.trim(), max }, userActor(u));
    rv('/agents');
    return r;
  }, 'Research started — leads land in the CRM when Apify finishes');
}

export async function syncRunAction(id?: string) {
  return safe(async () => {
    await requireAccess('agents', 'edit');
    const r = id ? await syncRun(id) : await syncAllRunning();
    rv('/agents', '/leads', '/dashboard');
    return r;
  });
}

export async function runStageAction(stage: Stage) {
  return safe(async () => {
    await requireAccess('agents', 'full');
    const r = await runStage(stage);
    rv('/agents', '/outreach', '/leads', '/dashboard');
    return r;
  }, `Stage "${stage}" finished`);
}

export async function buildDemoAction(companyId: string, rebuild = false) {
  return safe(async () => {
    const u = await requireAccess('demos', 'edit');
    const d = await ensureDemo(companyId, userActor(u), rebuild);
    rv(`/leads/${companyId}`, '/leads');
    return d;
  }, 'Demo ready');
}

export async function draftOutreachAction(companyId: string) {
  return safe(async () => {
    const u = await requireAccess('messages', 'edit');
    const r = await createDrafts(companyId, userActor(u));
    rv(`/leads/${companyId}`, '/outreach');
    return r;
  }, 'Drafts created — review them in Outreach');
}

// ───── Outreach queue ─────
export async function approveMessageAction(id: string) { return safe(async () => { const u = await requireAccess('messages', 'edit'); await approveMessage(id, userActor(u)); rv('/outreach'); }, 'Approved'); }
export async function approveSequenceAction(companyId: string) { return safe(async () => { const u = await requireAccess('messages', 'edit'); await approveForCompany(companyId, userActor(u)); rv('/outreach', `/leads/${companyId}`); }, 'Sequence approved'); }
export async function rejectMessageAction(id: string) { return safe(async () => { const u = await requireAccess('messages', 'edit'); await rejectMessage(id, userActor(u)); rv('/outreach'); }, 'Rejected'); }
export async function editMessageAction(id: string, subject: string | null, body: string) { return safe(async () => { const u = await requireAccess('messages', 'edit'); await editMessage(id, subject, body, userActor(u)); rv('/outreach'); }, 'Saved'); }
export async function markSentAction(id: string) { return safe(async () => { const u = await requireAccess('messages', 'edit'); await markSentManually(id, userActor(u)); rv('/outreach', '/leads'); }, 'Marked as sent'); }
export async function sendDueNowAction() { return safe(async () => { const u = await requireAccess('messages', 'edit'); const r = await sendDueEmails(userActor(u)); rv('/outreach', '/dashboard'); return r; }); }
export async function sendReplyAction(id: string) { return safe(async () => { const u = await requireAccess('messages', 'edit'); await sendReplyNow(id, userActor(u)); rv('/outreach'); }, 'Reply sent'); }

export async function logReplyAction(companyId: string, text: string, channel: 'email' | 'instagram' | 'whatsapp') {
  return safe(async () => {
    const u = await requireAccess('messages', 'edit');
    if (!text.trim()) throw new Error('Paste the reply text');
    const r = await handleInbound({ companyId, body: text, channel }, userActor(u));
    rv(`/leads/${companyId}`, '/outreach', '/leads');
    return r;
  }, 'Reply logged and classified');
}

export async function syncGmailAction() {
  return safe(async () => {
    const u = await requireAccess('messages', 'edit');
    if (!(await googleStatus()).connected) throw new Error('Connect Google first (Settings → Connections).');
    const sent = await sql`select distinct lower(ct.email) e from contacts ct join messages m on m.company_id = ct.company_id where m.direction = 'out' and m.status = 'sent' and ct.email is not null and m.sent_at > now() - interval '30 days'`;
    const found = await gmailRepliesFrom(sent.map((r) => r.e as string));
    let n = 0;
    for (const m of found) {
      const [dupe] = await sql`select 1 from messages where direction = 'in' and provider_id = ${m.id}`;
      if (dupe) continue;
      const r = await handleInbound({ from: m.from, subject: m.subject, body: m.body }, userActor(u));
      if (r.matched) { await sql`update messages set provider_id = ${m.id} where company_id = ${r.companyId} and direction = 'in' and provider_id is null`; n++; }
    }
    rv('/outreach', '/leads');
    return { checked: found.length, new_replies: n };
  });
}

// ───── Money & meetings ─────
export async function logPaymentAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('money', 'edit');
    const companyId = s(fd.get('company_id'));
    const amount = Number(fd.get('amount'));
    const kind = String(fd.get('kind') ?? 'deposit');
    if (!(amount > 0)) throw new Error('Enter an amount');
    await sql`insert into payments (company_id, kind, amount, currency, note, logged_by) values (${companyId}, ${kind}, ${amount}, ${s(fd.get('currency')) ?? 'EGP'}, ${s(fd.get('note'))}, ${u.name})`;
    if (companyId && kind === 'deposit') await sql`update companies set status = 'deposit_paid', updated_at = now() where id = ${companyId} and status in ('replied','meeting_booked','meeting_confirmed')`;
    if (companyId && kind === 'balance') await sql`update companies set status = 'paid_full', updated_at = now() where id = ${companyId}`;
    await logActivity(userActor(u), `logged ${kind} ${amount}`, 'payment', companyId ?? undefined);
    rv('/money', '/dashboard', companyId ? `/leads/${companyId}` : '/leads');
  }, 'Payment logged');
}

export async function addMeetingAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('messages', 'edit');
    const companyId = s(fd.get('company_id'));
    const at = s(fd.get('starts_at'));
    if (!at) throw new Error('Pick a date and time');
    await sql`insert into meetings (company_id, title, starts_at, link, source) values (${companyId}, ${s(fd.get('title')) ?? 'Demo review'}, ${at}, ${s(fd.get('link'))}, 'manual')`;
    if (companyId) await sql`update companies set status = 'meeting_booked', updated_at = now() where id = ${companyId} and status in ('new','researched','demo_ready','contacted','followup_1','followup_2','replied')`;
    await logActivity(userActor(u), 'added meeting', 'meeting', companyId ?? undefined);
    rv('/meetings', '/leads', '/dashboard');
  }, 'Meeting added');
}

export async function meetingOutcomeAction(id: string, patch: { confirmed?: boolean; attended?: boolean; outcome?: string }) {
  return safe(async () => {
    const u = await requireAccess('messages', 'edit');
    const [m] = await sql`update meetings set confirmed = coalesce(${patch.confirmed ?? null}, confirmed), attended = coalesce(${patch.attended ?? null}, attended), outcome = coalesce(${patch.outcome ?? null}, outcome) where id = ${id} returning company_id`;
    if (m?.company_id && patch.confirmed) await sql`update companies set status = 'meeting_confirmed', updated_at = now() where id = ${m.company_id} and status = 'meeting_booked'`;
    await logActivity(userActor(u), 'updated meeting', 'meeting', id);
    rv('/meetings', '/leads');
  });
}

// ───── Proposals ─────
export async function writeProposalAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('proposals', 'edit');
    const jobText = s(fd.get('job_text'));
    if (!jobText) throw new Error('Paste the job text');
    const r = await writeProposal({ platform: (s(fd.get('platform')) as 'upwork' | 'fiverr') ?? 'upwork', jobText, questions: s(fd.get('questions')) ?? undefined, budget: s(fd.get('budget')) ?? undefined }, userActor(u));
    rv('/proposals');
    return r;
  }, 'Proposal drafted');
}
export async function proposalStatusAction(id: string, status: string) {
  return safe(async () => { const u = await requireAccess('proposals', 'edit'); if (!['draft', 'sent', 'replied', 'won', 'lost'].includes(status)) throw new Error('bad status'); await sql`update proposals set status = ${status} where id = ${id}`; await logActivity(userActor(u), `proposal → ${status}`, 'proposal', id); rv('/proposals'); });
}

// ───── Content ─────
export async function createPostAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('content', 'edit');
    const idea = s(fd.get('idea'));
    if (!idea) throw new Error('Describe the post idea');
    const type = String(fd.get('type') ?? 'post');
    const platforms = fd.getAll('platforms').map(String).filter(Boolean);
    const pl = platforms.length ? platforms : ['instagram'];
    const g = await generateCaptions(idea, type, pl, (s(fd.get('lang')) as 'ar-eg' | 'en') ?? 'ar-eg');
    const media = (s(fd.get('media')) ?? '').split(/\s+/).filter((x) => /^https?:\/\//.test(x));
    const [r] = await sql`insert into posts (type, idea, captions, script, platforms, media_urls, status, scheduled_at, created_by)
      values (${type}, ${idea}, ${sql.json(g.captions as never)}, ${g.script}, ${pl}, ${sql.json(media as never)}, 'written', ${s(fd.get('scheduled_at'))}, ${u.name}) returning id`;
    await logActivity(agentActor('copywriter'), 'wrote captions', 'post', r.id, { by: u.name });
    rv('/content');
  }, 'Captions written');
}
export async function postStatusAction(id: string, status: string, note?: string) {
  return safe(async () => {
    const u = await requireAccess('content', 'edit');
    if (!['idea', 'written', 'designed', 'approved', 'published', 'rejected'].includes(status)) throw new Error('bad status');
    await sql`update posts set status = ${status}, note = coalesce(${note ?? null}, note) where id = ${id}`;
    await logActivity(userActor(u), `post → ${status}`, 'post', id);
    rv('/content');
  });
}
export async function updatePostAction(id: string, captions: Record<string, string>, media: string) {
  return safe(async () => {
    await requireAccess('content', 'edit');
    const urls = media.split(/\s+/).filter((x) => /^https?:\/\//.test(x));
    await sql`update posts set captions = ${sql.json(captions as never)}, media_urls = ${sql.json(urls as never)} where id = ${id}`;
    rv('/content');
  }, 'Saved');
}
export async function publishPostAction(id: string) {
  return safe(async () => { const u = await requireAccess('content', 'full'); const r = await publishPost(id, userActor(u)); rv('/content'); return r; });
}

// ───── Analytics ─────
export async function syncSocialAction() { return safe(async () => { const u = await requireAccess('analytics', 'view'); const r = await syncSocial(userActor(u)); rv('/analytics'); return r; }); }
export async function weeklyReportAction() { return safe(async () => { await requireAccess('analytics', 'view'); return { report: await weeklyReport() }; }); }

// ───── Client projects ─────
export async function updateProjectAction(id: string, patch: { status?: string; notes?: string; handed_over?: boolean }) {
  return safe(async () => {
    const u = await requireAccess('demos', 'edit');
    await sql`update client_projects set status = coalesce(${patch.status ?? null}, status), notes = coalesce(${patch.notes ?? null}, notes), handed_over = coalesce(${patch.handed_over ?? null}, handed_over) where id = ${id}`;
    await logActivity(userActor(u), 'updated client project', 'client_project', id);
    rv('/projects');
  });
}
