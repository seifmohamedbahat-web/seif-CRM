import { sql } from '../db';
import { logActivity, agentActor, type Actor } from '../activity';
import * as apify from '../integrations/apify';
import { siteEmails } from '../site-emails';
import { decisionMakers } from '../integrations/apollo';
import { companyEmails } from '../integrations/scrupp';
import { has } from '../env';
import { errMsg, extractEmails, extractPhone, isRealWebsite } from '../util';
import type { LeadMode } from '../settings';
import { studyAndDraft } from './study';
import { later } from '../later';
import { notify } from '../notify';

export type LeadInput = {
  name: string; industry?: string | null; country?: string | null; city?: string | null; address?: string | null;
  phone?: string | null; whatsapp?: string | null; website?: string | null; instagram?: string | null; facebook?: string | null;
  linkedin?: string | null; /** Public details kept for the study agent. */ facts?: Record<string, unknown>;
  maps_url?: string | null; source: 'google_maps' | 'instagram' | 'linkedin' | 'manual' | 'csv' | 'other'; source_ref?: string | null;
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
  const channel = email ? 'email' : igHandle ? 'instagram' : l.source === 'linkedin' && l.linkedin ? 'linkedin' : l.phone || l.whatsapp ? 'whatsapp' : 'email';
  const hasWeb = isRealWebsite(l.website);
  const lang = l.language ?? languageFor(l.country);
  const status = email || igHandle || l.linkedin || l.phone || l.whatsapp ? 'researched' : 'new';
  const score = scoreLead({ ...l, instagram: igHandle });

  let existing: { id: string }[] = [];
  if (l.source_ref) existing = await sql`select id from companies where source = ${l.source} and source_ref = ${l.source_ref}`;
  if (!existing.length && igHandle) existing = await sql`select id from companies where lower(instagram) = ${igHandle.toLowerCase()}`;
  if (!existing.length && email) existing = await sql`select company_id as id from contacts where lower(email) = ${email} limit 1`;

  if (existing.length) {
    const id = existing[0].id;
    await sql`update companies set
      industry = coalesce(industry, ${l.industry ?? null}), city = coalesce(city, ${l.city ?? null}), phone = coalesce(phone, ${l.phone ?? null}),
      instagram = coalesce(instagram, ${igHandle}), facebook = coalesce(facebook, ${l.facebook ?? null}), linkedin = coalesce(linkedin, ${l.linkedin ?? null}),
      facts = coalesce(facts, ${l.facts ? sql.json(l.facts as never) : null}), updated_at = now()
      where id = ${id}`;
    if (email) {
      const has = await sql`select 1 from contacts where company_id = ${id} and lower(email) = ${email}`;
      if (!has.length) await sql`insert into contacts (company_id, name, email, phone, instagram) values (${id}, ${l.contactName ?? null}, ${email}, ${l.phone ?? null}, ${igHandle})`;
    }
    return { id, created: false };
  }

  const [row] = await sql`insert into companies
    (name, industry, country, city, address, phone, whatsapp, website, has_website, instagram, facebook, maps_url, source, source_ref, status,
     channel_pref, language, rating, reviews_count, followers, bio, score, notes, linkedin, facts)
    values (${l.name}, ${l.industry ?? null}, ${l.country ?? null}, ${l.city ?? null}, ${l.address ?? null}, ${l.phone ?? null}, ${l.whatsapp ?? l.phone ?? null},
     ${l.website ?? null}, ${hasWeb}, ${igHandle}, ${l.facebook ?? null}, ${l.maps_url ?? null}, ${l.source}, ${l.source_ref ?? null}, ${status},
     ${channel}, ${lang}, ${l.rating ?? null}, ${l.reviews_count ?? null}, ${l.followers ?? null}, ${l.bio ?? null}, ${score}, ${l.notes ?? null}, ${l.linkedin ?? null}, ${l.facts ? sql.json(l.facts as never) : null})
    returning id`;
  await sql`insert into contacts (company_id, name, email, phone, instagram) values (${row.id}, ${l.contactName ?? null}, ${email}, ${l.phone ?? null}, ${igHandle})`;
  return { id: row.id, created: true };
}

// ───────── Apify-backed research agents ─────────
/** query may hold several kinds of business separated by commas. */
export type ResearchInput = { mode: LeadMode; query: string; location: string; max: number; /** Study each new lead and draft its messages when the run ends. */ write?: boolean };
const AGENT: Record<LeadMode, string> = { email: 'lead-email', instagram: 'lead-instagram', linkedin: 'lead-linkedin' };
const LEAD_AGENTS = [...Object.values(AGENT), 'lead-facebook'];

export async function startResearch(inp: ResearchInput, actor: Actor): Promise<{ runs: string[] }> {
  const max = Math.min(Math.max(inp.max || 20, 1), 200);
  const queries = [...new Set(inp.query.split(',').map((q) => q.trim()).filter(Boolean))].slice(0, 8);
  if (!queries.length || !inp.location.trim()) throw new Error('Choose what to search for and where.');
  const save = async (q: string, run: { id: string; datasetId: string }, items: number) => {
    const [row] = await sql`insert into agent_runs (agent, status, input, external_id, created_by)
      values (${AGENT[inp.mode]}, 'running', ${sql.json({ ...inp, query: q, max: items, datasetId: run.datasetId } as never)}, ${run.id}, ${actor.name}) returning id`;
    await logActivity(actor, `started ${AGENT[inp.mode]} research`, 'agent_run', row.id, { ...inp, query: q });
    return row.id as string;
  };
  // Google Maps takes every kind of business in one run. The other two search one phrase at a time.
  if (inp.mode === 'email') return { runs: [await save(queries.join(', '), await apify.startRun(apify.ACTORS.maps, { searchStringsArray: queries, locationQuery: inp.location, maxCrawledPlacesPerSearch: max, language: 'en' }), max * queries.length)] };
  const runs: string[] = [];
  for (const q of queries) {
    const run = inp.mode === 'instagram'
      ? await apify.startRun(apify.ACTORS.instagram, { search: `${q} ${inp.location.split(',')[0]}`.trim(), searchType: 'user', searchLimit: max, resultsType: 'details', resultsLimit: 1 })
      : await apify.startRun(apify.ACTORS.linkedin, { searchQuery: q, locations: [inp.location], scraperMode: 'full', maxItems: max });
    runs.push(await save(q, run, max));
  }
  return { runs };
}

type Item = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const n = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v && !isNaN(+v) ? +v : null);

const texts = (v: unknown, k?: string) => (Array.isArray(v) ? v.map((x) => s(k ? (x as Item)?.[k] : x)).filter(Boolean).slice(0, 6) as string[] : []);
const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && !v.length)));

export function mapMaps(it: Item, loc: string): LeadInput | null {
  if (it.permanentlyClosed || it.temporarilyClosed) return null;
  const website = s(it.website);
  if (isRealWebsite(website)) return null; // the whole point: businesses WITHOUT a website
  const emails = Array.isArray(it.emails) ? (it.emails as string[]) : extractEmails(JSON.stringify(it));
  const name = s(it.title);
  if (!name) return null;
  return {
    name, industry: s(it.categoryName) ?? (Array.isArray(it.categories) ? (it.categories as string[])[0] : null), country: s(it.countryCode), city: s(it.city) ?? loc.split(',')[0],
    address: s(it.address), phone: s(it.phoneUnformatted) ?? s(it.phone), website, maps_url: s(it.url), source: 'google_maps', source_ref: s(it.placeId) ?? s(it.url),
    email: emails[0] ?? null, rating: n(it.totalScore), reviews_count: n(it.reviewsCount),
    // Many businesses without a site put their Facebook or Instagram page in the website field.
    facebook: texts(it.facebooks)[0] ?? (/facebook\.com/i.test(website ?? '') ? website : null),
    instagram: texts(it.instagrams)[0] ?? (/instagram\.com/i.test(website ?? '') ? website : null),
    facts: clean({ about: s(it.description), categories: texts(it.categories), review_topics: texts(it.reviewsTags, 'title'), price: s(it.price), area: s(it.neighborhood), photos: n(it.imagesCount), opening_hours: Array.isArray(it.openingHours) && it.openingHours.length ? 'listed' : null }),
  };
}

export function mapInstagram(it: Item, query: string, loc: string): LeadInput | null {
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
    facts: clean({ recent_posts: texts(it.latestPosts, 'caption').map((t) => t.slice(0, 220)), posts: n(it.postsCount) }),
  };
}

export function mapLinkedIn(it: Item, query: string): LeadInput | null {
  const name = s(it.name), url = s(it.linkedinUrl), website = s(it.website);
  if (!name || !url || !/^https:\/\/([\w-]+\.)?linkedin\.com\//i.test(url) || isRealWebsite(website)) return null; // most companies there have a site: only the ones without are useful
  const at = (Array.isArray(it.locations) ? it.locations : []) as { headquarter?: boolean; line1?: string; parsed?: { city?: string; countryCode?: string } }[];
  const hq = at.find((l) => l.headquarter) ?? at[0];
  const about = s(it.description) ?? '';
  return {
    name, industry: query, country: hq?.parsed?.countryCode ?? null, city: hq?.parsed?.city ?? null, address: s(hq?.line1), phone: s(it.phone) ?? extractPhone(about), email: extractEmails(about)[0] ?? null,
    website, linkedin: url, source: 'linkedin', source_ref: s(it.universalName) ?? url, bio: about.slice(0, 500), followers: n(it.followerCount),
    facts: clean({ tagline: s(it.tagline), employees: n(it.employeeCount), specialities: texts(it.specialities) }),
  };
}

/** Fills in the email and phone that a Facebook page shows. Never replaces what is already there. */
async function saveFacebook(it: Item): Promise<boolean> {
  const page = s(it.facebookUrl), email = extractEmails(s(it.email))[0];
  if (!page || !email) return false;
  const rows = await sql`select id from companies where facebook = ${page}`;
  for (const { id } of rows) {
    const has = await sql`select 1 from contacts where company_id = ${id} and email is not null`;
    if (has.length) continue;
    await sql`update contacts set email = ${email} where id = (select id from contacts where company_id = ${id} order by is_primary desc, created_at limit 1)`;
    await sql`update companies set channel_pref = 'email', score = least(100, score + 20), updated_at = now() where id = ${id}`;
  }
  return rows.length > 0;
}

/** One message per search, never one per lead. */
const told = (run: Record<string, unknown>, title: string, body: string) => {
  const i = run.input as { query?: string; location?: string };
  return notify({ kind: 'agent', title, body: `${[i.query, i.location].filter(Boolean).join(' in ')}\n${body}`.trim(), href: '/leads' });
};

/** Pull finished Apify runs into the CRM. Safe to call repeatedly (cron, UI poll, or the chat agent). */
export async function syncRun(runId: string): Promise<{ state: 'running' | 'succeeded' | 'failed'; created?: number; updated?: number; skipped?: number; error?: string }> {
  const [run] = await sql`select * from agent_runs where id = ${runId}`;
  if (!run) throw new Error('Run not found');
  if (run.status !== 'running') return { state: run.status, ...(run.output as object) };
  try {
    const a = await apify.getRun(run.external_id);
    if (['READY', 'RUNNING', 'TIMING-OUT'].includes(a.status)) return { state: 'running' };
    if (a.status !== 'SUCCEEDED') {
      await sql`update agent_runs set status = 'failed', error = ${'Apify run ' + a.status}, finished_at = now() where id = ${runId} and status = 'running'`;
      await told(run, 'Lead search failed', `Apify: ${a.status}`);
      return { state: 'failed', error: a.status };
    }
    const inp = run.input as ResearchInput & { datasetId: string; leads?: string[] };
    const items = await apify.getItems(inp.datasetId, Math.max(inp.max * 2, 60));
    const actor = agentActor(run.agent);
    // Claim the run first, so two open tabs checking at the same moment never import it twice.
    const claimed = await sql`update agent_runs set status = 'succeeded', finished_at = now() where id = ${runId} and status = 'running' returning id`;
    if (!claimed.length) return { state: 'succeeded' };
    let output: Record<string, number>;
    let write: string[] = [];
    if (run.agent === 'lead-facebook') {
      let found = 0;
      for (const it of items) if (await saveFacebook(it)) found++;
      output = { emails_found: found, total: items.length };
      write = inp.write ? inp.leads ?? [] : [];
      await logActivity(actor, `found ${found} emails on Facebook pages`, 'agent_run', runId, output);
      if (found) await told(run, `Found ${found} emails for your new leads`, '');
    } else {
      let created = 0, updated = 0, skipped = 0, with_email = 0;
      const fresh: string[] = [], pages: string[] = [];
      for (const it of items) {
        const lead = inp.mode === 'email' ? mapMaps(it, inp.location) : inp.mode === 'linkedin' ? mapLinkedIn(it, inp.query) : mapInstagram(it, inp.query, inp.location);
        if (!lead) { skipped++; continue; }
        const r = await upsertLead(lead);
        if (r.created) { created++; fresh.push(r.id); } else updated++;
        if (lead.email) with_email++; else if (r.created && lead.facebook) pages.push(lead.facebook);
      }
      output = { created, updated, skipped, with_email, total: items.length };
      await logActivity(actor, `ingested ${created} new leads (${skipped} skipped: already have a website)`, 'agent_run', runId, output);
      await told(run, created ? `${created} new ${created === 1 ? 'lead' : 'leads'} found` : 'Lead search finished, no new leads', `${with_email} with an email, ${updated} already in your CRM, ${skipped} skipped because they have a website.`);
      // Google does not show emails. For leads with a Facebook page, one more run reads the email from the page.
      let next = false;
      if (pages.length) try {
        const fb = await apify.startRun(apify.ACTORS.facebook, { startUrls: pages.map((url) => ({ url })) });
        await sql`insert into agent_runs (agent, status, input, external_id, created_by) values ('lead-facebook', 'running', ${sql.json({ query: 'emails from Facebook pages', location: inp.location, max: pages.length, datasetId: fb.datasetId, write: inp.write, leads: fresh } as never)}, ${fb.id}, ${run.agent})`;
        next = true;
      } catch (e) { console.error('Facebook step not started:', errMsg(e)); }
      if (inp.write && !next) write = fresh;
    }
    await sql`update agent_runs set output = ${sql.json(output as never)} where id = ${runId}`;
    if (write.length) await later(() => studyAndDraft(write));
    return { state: 'succeeded', ...output };
  } catch (e) {
    await sql`update agent_runs set status = 'failed', error = ${errMsg(e)}, finished_at = now() where id = ${runId}`;
    await told(run, 'Lead search failed', errMsg(e));
    return { state: 'failed', error: errMsg(e) };
  }
}

export async function syncAllRunning() {
  const rows = await sql`select id from agent_runs where status = 'running' and agent = any(${LEAD_AGENTS})`;
  const out = [];
  for (const r of rows) out.push({ id: r.id, ...(await syncRun(r.id)) });
  return out;
}

/** Emails for a lead that has a website: what the website itself shows, without a limit. When it shows none, the people who decide from Apollo, and then Scrupp. Both have a few free credits a month. */
export async function findEmails(companyId: string): Promise<number> {
  const [c] = await sql`select website from companies where id = ${companyId}`;
  if (!c?.website || !isRealWebsite(c.website)) throw new Error('This lead has no website of its own, so there is nowhere to look');
  const site = /^https?:\/\//i.test(c.website) ? c.website : `https://${c.website}`;
  let found: { name?: string | null; email: string; position?: string | null; verified?: boolean }[] = [], problem: unknown;
  try { found = (await siteEmails(site)).map((email) => ({ email })); } catch (e) { problem = e; }
  const domain = new URL(site).hostname.replace(/^www\./, '');
  for (const look of [has('APOLLO_API_KEY') && decisionMakers, has('SCRUPP_API_KEY') && companyEmails]) {
    if (found.length || !look) continue;
    try { found = await look(domain); problem = null; } catch (e) { problem = e; }
  }
  if (!found.length && problem) throw problem;
  let added = 0;
  for (const f of found) added += (await sql`insert into contacts (company_id, name, email, role, email_status, is_primary)
    select ${companyId}, ${f.name ?? null}, ${f.email}, ${f.position ?? null}, ${f.verified ? 'valid' : 'unknown'}, not exists (select 1 from contacts where company_id = ${companyId} and email is not null)
    where not exists (select 1 from contacts where company_id = ${companyId} and lower(email) = lower(${f.email}))`).count;
  return added;
}
