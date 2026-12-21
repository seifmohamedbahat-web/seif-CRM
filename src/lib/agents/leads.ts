import { sql } from '../db';
import { logActivity, agentActor, type Actor } from '../activity';
import * as apify from '../integrations/apify';
import { domainEmails } from '../integrations/hunter';
import { errMsg, extractEmails, extractPhone, isRealWebsite } from '../util';

export type LeadInput = {
  name: string; industry?: string | null; country?: string | null; city?: string | null; address?: string | null;
  phone?: string | null; whatsapp?: string | null; website?: string | null; instagram?: string | null; facebook?: string | null;
  maps_url?: string | null; source: 'google_maps' | 'instagram' | 'manual' | 'csv' | 'other'; source_ref?: string | null;
  email?: string | null; contactName?: string | null; bio?: string | null; rating?: number | null; reviews_count?: number | null; followers?: number | null;
  language?: 'ar-eg' | 'ar-gulf' | 'en' | null; notes?: string | null;
};

const GULF = ['SA', 'AE', 'KW', 'QA', 'BH', 'OM'];
export function languageFor(country?: string | null): 'ar-eg' | 'ar-gulf' | 'en' {
  const c = (country ?? '').toUpperCase();
  if (c === 'EG' || /egypt|مصر/i.test(country ?? '')) return 'ar-eg';
  if (GULF.includes(c) || /saudi|emirates|uae|kuwait|qatar|bahrain|oman|السعود|الإمارات|الكويت|قطر/i.test(country ?? '')) return 'ar-gulf';
  return 'en';
}

export function scoreLead(l: LeadInput): number {
  let s = 0;
  if (!isRealWebsite(l.website)) s += 30;
  if (l.email) s += 20;
  if (l.phone || l.whatsapp) s += 10;
  if (l.instagram) s += 10;
  if ((l.rating ?? 0) >= 4 && (l.reviews_count ?? 0) >= 15) s += 20;
  if ((l.followers ?? 0) >= 1000) s += 10;
  return Math.min(100, s);
}

/** Insert or enrich. Never overwrites existing non-empty fields and never deletes. */
export async function upsertLead(l: LeadInput): Promise<{ id: string; created: boolean }> {
  const igHandle = l.instagram?.replace(/^.*instagram\.com\//i, '').replace(/[/@?].*$/g, '') || null;
  const email = l.email?.toLowerCase() || null;
  const channel = email ? 'email' : igHandle ? 'instagram' : l.phone || l.whatsapp ? 'whatsapp' : 'email';
  const hasWeb = isRealWebsite(l.website);
  const lang = l.language ?? languageFor(l.country);
  const status = email || igHandle || l.phone || l.whatsapp ? 'researched' : 'new';
  const score = scoreLead({ ...l, instagram: igHandle });

  let existing: { id: string }[] = [];
  if (l.source_ref) existing = await sql`select id from companies where source = ${l.source} and source_ref = ${l.source_ref}`;
  if (!existing.length && igHandle) existing = await sql`select id from companies where lower(instagram) = ${igHandle.toLowerCase()}`;
  if (!existing.length && email) existing = await sql`select company_id as id from contacts where lower(email) = ${email} limit 1`;

  if (existing.length) {
    const id = existing[0].id;
    await sql`update companies set
      industry = coalesce(industry, ${l.industry ?? null}), city = coalesce(city, ${l.city ?? null}), phone = coalesce(phone, ${l.phone ?? null}),
      instagram = coalesce(instagram, ${igHandle}), facebook = coalesce(facebook, ${l.facebook ?? null}), updated_at = now()
      where id = ${id}`;
    if (email) {
      const has = await sql`select 1 from contacts where company_id = ${id} and lower(email) = ${email}`;
      if (!has.length) await sql`insert into contacts (company_id, name, email, phone, instagram) values (${id}, ${l.contactName ?? null}, ${email}, ${l.phone ?? null}, ${igHandle})`;
    }
    return { id, created: false };
  }

  const [row] = await sql`insert into companies
    (name, industry, country, city, address, phone, whatsapp, website, has_website, instagram, facebook, maps_url, source, source_ref, status,
     channel_pref, language, rating, reviews_count, followers, bio, score, notes)
    values (${l.name}, ${l.industry ?? null}, ${l.country ?? null}, ${l.city ?? null}, ${l.address ?? null}, ${l.phone ?? null}, ${l.whatsapp ?? l.phone ?? null},
     ${l.website ?? null}, ${hasWeb}, ${igHandle}, ${l.facebook ?? null}, ${l.maps_url ?? null}, ${l.source}, ${l.source_ref ?? null}, ${status},
     ${channel}, ${lang}, ${l.rating ?? null}, ${l.reviews_count ?? null}, ${l.followers ?? null}, ${l.bio ?? null}, ${score}, ${l.notes ?? null})
    returning id`;
  await sql`insert into contacts (company_id, name, email, phone, instagram) values (${row.id}, ${l.contactName ?? null}, ${email}, ${l.phone ?? null}, ${igHandle})`;
  return { id: row.id, created: true };
}

// ───────── Apify-backed research agents ─────────
export type ResearchInput = { mode: 'email' | 'instagram'; query: string; location: string; max: number };

export async function startResearch(inp: ResearchInput, actor: Actor): Promise<{ runId: string }> {
  const max = Math.min(Math.max(inp.max || 20, 1), 100);
  const agent = inp.mode === 'email' ? 'lead-email' : 'lead-instagram';
  const run =
    inp.mode === 'email'
      ? await apify.startRun(apify.ACTORS.maps, { searchStringsArray: [inp.query], locationQuery: inp.location, maxCrawledPlacesPerSearch: max, language: 'en', skipClosedPlaces: true })
      : await apify.startRun(apify.ACTORS.instagram, { search: `${inp.query} ${inp.location}`.trim(), searchType: 'user', searchLimit: max, resultsType: 'details', resultsLimit: 1 });
  const [row] = await sql`insert into agent_runs (agent, status, input, external_id, created_by)
    values (${agent}, 'running', ${sql.json({ ...inp, max, datasetId: run.datasetId } as never)}, ${run.id}, ${actor.name}) returning id`;
  await logActivity(actor, `started ${agent} research`, 'agent_run', row.id, inp);
  return { runId: row.id };
}

type Item = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const n = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v && !isNaN(+v) ? +v : null);

function mapMaps(it: Item, loc: string): LeadInput | null {
  if (it.permanentlyClosed) return null;
  const website = s(it.website);
  if (isRealWebsite(website)) return null; // the whole point: businesses WITHOUT a website
  const emails = Array.isArray(it.emails) ? (it.emails as string[]) : extractEmails(JSON.stringify(it));
  const name = s(it.title);
  if (!name) return null;
  return {
    name, industry: s(it.categoryName) ?? (Array.isArray(it.categories) ? (it.categories as string[])[0] : null), country: s(it.countryCode), city: s(it.city) ?? loc.split(',')[0],
    address: s(it.address), phone: s(it.phoneUnformatted) ?? s(it.phone), website, maps_url: s(it.url), source: 'google_maps', source_ref: s(it.placeId) ?? s(it.url),
    email: emails[0] ?? null, rating: n(it.totalScore), reviews_count: n(it.reviewsCount),
    facebook: Array.isArray(it.facebooks) ? (it.facebooks as string[])[0] : null,
    instagram: Array.isArray(it.instagrams) ? (it.instagrams as string[])[0] : null,
  };
}

function mapInstagram(it: Item, query: string, loc: string): LeadInput | null {
  const username = s(it.username);
  if (!username || it.private === true) return null;
  const ext = s(it.externalUrl) ?? (Array.isArray(it.externalUrls) ? s((it.externalUrls as { url?: string }[])[0]?.url) : null);
  if (isRealWebsite(ext)) return null; // already has a real website
  const bio = s(it.biography) ?? '';
  const email = s(it.businessEmail) ?? s(it.publicEmail) ?? extractEmails(bio)[0] ?? null;
  return {
    name: s(it.fullName) ?? username, industry: s(it.businessCategoryName) ?? query, city: loc.split(',')[0], country: /egypt|alex|cairo|مصر/i.test(loc) ? 'EG' : null,
    phone: s(it.businessPhoneNumber) ?? s(it.publicPhoneNumber) ?? extractPhone(bio), instagram: username, website: ext, source: 'instagram', source_ref: username.toLowerCase(),
    email, bio: bio.slice(0, 500), followers: n(it.followersCount),
  };
}

/** Pull finished Apify runs into the CRM. Safe to call repeatedly (cron, UI poll, or the chat agent). */
export async function syncRun(runId: string): Promise<{ state: 'running' | 'succeeded' | 'failed'; created?: number; updated?: number; skipped?: number; error?: string }> {
  const [run] = await sql`select * from agent_runs where id = ${runId}`;
  if (!run) throw new Error('Run not found');
  if (run.status !== 'running') return { state: run.status, ...(run.output as object) };
  try {
    const a = await apify.getRun(run.external_id);
    if (['READY', 'RUNNING', 'TIMING-OUT'].includes(a.status)) return { state: 'running' };
    if (a.status !== 'SUCCEEDED') {
      await sql`update agent_runs set status = 'failed', error = ${'Apify run ' + a.status}, finished_at = now() where id = ${runId}`;
      return { state: 'failed', error: a.status };
    }
    const inp = run.input as ResearchInput & { datasetId: string };
    const items = await apify.getItems(inp.datasetId, Math.max(inp.max * 3, 60));
    let created = 0, updated = 0, skipped = 0;
    const actor = agentActor(run.agent);
    for (const it of items) {
      const lead = inp.mode === 'email' ? mapMaps(it, inp.location) : mapInstagram(it, inp.query, inp.location);
      if (!lead) { skipped++; continue; }
      // Hunter fallback only when we know a real domain (rare for no-website businesses; skipped otherwise).
      const r = await upsertLead(lead);
      r.created ? created++ : updated++;
    }
    const output = { created, updated, skipped, total: items.length };
    await sql`update agent_runs set status = 'succeeded', output = ${sql.json(output as never)}, finished_at = now() where id = ${runId}`;
    await logActivity(actor, `ingested ${created} new leads (${skipped} skipped: already have a website)`, 'agent_run', runId, output);
    return { state: 'succeeded', ...output };
  } catch (e) {
    await sql`update agent_runs set status = 'failed', error = ${errMsg(e)}, finished_at = now() where id = ${runId}`;
    return { state: 'failed', error: errMsg(e) };
  }
}

export async function syncAllRunning() {
  const rows = await sql`select id from agent_runs where status = 'running' and agent in ('lead-email','lead-instagram')`;
  const out = [];
  for (const r of rows) out.push({ id: r.id, ...(await syncRun(r.id)) });
  return out;
}

export async function enrichWithHunter(companyId: string) {
  const [c] = await sql`select website from companies where id = ${companyId}`;
  if (!c?.website || !isRealWebsite(c.website)) return 0;
  const domain = new URL(c.website.startsWith('http') ? c.website : `https://${c.website}`).hostname.replace(/^www\./, '');
  const found = await domainEmails(domain);
  for (const f of found) await sql`insert into contacts (company_id, email, role, email_status, is_primary) values (${companyId}, ${f.email}, ${f.position ?? null}, 'unknown', false)`;
  return found.length;
}
