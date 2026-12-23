// The deal behind a client website: what you agreed, its price, what is paid, and where the site is.
import { look, sql } from './db';
import { logActivity, SYSTEM, type Actor } from './activity';
import { markClient } from './clients';
import { CURRENCIES, DEAL_STATUS, DETAILS, type DealStatus } from './deal-status';
import { isSiteKind, SITE_KINDS, type SiteKind } from './payments';
import { rand, slugify } from './util';

export { CURRENCIES, DEAL_STATUS, type DealStatus } from './deal-status';
export type DealInput = {
  id?: string | null; companyId?: string | null; name?: string | null; /** Shopify, or coded by hand. */ kind?: SiteKind | null; scope?: string | null; price?: number | null; currency?: string | null; deposit?: number | null; /** 2027-01-15 */ due?: string | null;
  status?: DealStatus | null; live?: string | null; repo?: string | null; drive?: string | null; notes?: string | null; lostReason?: string | null; /** What belongs to its kind, see DETAILS. Only the given ones change, an empty text clears one. */ details?: Partial<Record<string, string>> | null;
};
export type Deal = {
  id: string; company_id: string | null; company: string | null; name: string; kind: SiteKind; scope: string | null; price: number | null; currency: string; deposit: number | null; due: string | null; status: DealStatus; late: boolean;
  live_url: string | null; repo_url: string | null; drive_url: string | null; notes: string | null; lost_reason: string | null; delivered_at: Date | null; created_at: Date; paid: number; left: number | null; details: Record<string, string>;
};
/** The address as people type it, as something that opens. */
const open = (v: string) => (/^https?:\/\//i.test(v) ? v : `https://${v}`).replace(/\/$/, '');
const site = (v?: string) => !!v && /^(https?:\/\/)?[^\s/]+\.[^\s]+$/i.test(v);
/** Every link of a deal, the live site first. */
export function dealLinks(d: Pick<Deal, 'live_url' | 'repo_url' | 'drive_url' | 'details' | 'kind'>): { name: string; url: string }[] {
  const x = d.details ?? {}, l: [string, string | null | undefined][] = [['Live site', d.live_url], ['Domain', site(x.domain) ? open(x.domain) : null], ['Store', d.kind === 'shopify' && site(x.store) ? open(x.store) : null], ['Shopify admin', d.kind === 'shopify' && site(x.store) ? `${open(x.store)}/admin` : null], ['Admin page', site(x.admin) ? open(x.admin) : null], ['Design', site(x.design) ? open(x.design) : null], ['GitHub', d.repo_url], ['Drive', d.drive_url]];
  return l.flatMap(([name, url]) => (url ? [{ name, url }] : [])).filter((a, i, all) => all.findIndex((b) => b.url === a.url) === i);
}

function link(v: string | null | undefined, what: string) {
  if (v == null) return v;
  const t = v.trim();
  if (!t) return '';
  if (!/^https?:\/\/[^\s]+\.[^\s]+$/i.test(t)) throw new Error(`${what} must be a full address that starts with https://`);
  return t;
}
/** Creates a deal, or changes the fields that are given. An empty text clears a field, a missing one stays as it is. */
export async function saveDeal(d: DealInput, actor: Actor = SYSTEM): Promise<string> {
  const name = d.name?.trim(), currency = d.currency?.toUpperCase();
  if ((!d.id || d.name != null) && !name) throw new Error('Give the deal a name, for example Website');
  for (const [what, n] of [['price', d.price], ['deposit', d.deposit]] as const) if (n != null && !(n >= 0 && n < 1e9)) throw new Error(`The ${what} is not a number`);
  if (currency && !CURRENCIES.includes(currency)) throw new Error(`Unknown currency. Use one of: ${CURRENCIES.join(', ')}`);
  if (d.kind && !isSiteKind(d.kind)) throw new Error(`Unknown kind of website. Use one of: ${Object.keys(SITE_KINDS).join(', ')}`);
  if (d.status && !Object.hasOwn(DEAL_STATUS, d.status)) throw new Error(`Unknown status. Use one of: ${Object.keys(DEAL_STATUS).join(', ')}`);
  if (d.due && !(/^20\d\d-\d\d-\d\d$/.test(d.due) && Date.parse(d.due))) throw new Error('The delivery date must be a date like 2027-01-31');
  const live = link(d.live, 'The live site'), repo = link(d.repo, 'The GitHub link'), drive = link(d.drive, 'The Drive link');
  const set: Record<string, unknown> = { name: name || undefined, kind: d.kind ?? undefined, scope: d.scope, price: d.price, currency, deposit: d.deposit, due_at: d.due === '' ? null : d.due, status: d.status ?? undefined, vercel_url: live, repo_url: repo, repo: repo == null ? repo : repo.replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\/$/, ''), drive_folder_url: drive, notes: d.notes, lost_reason: d.lostReason };
  const extra = Object.fromEntries(Object.entries(d.details ?? {}).filter(([k]) => Object.hasOwn(DETAILS, k)).map(([k, v]) => [k, String(v ?? '').trim().slice(0, 500)]));
  const given = Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined && (d.id ? true : v !== null)).map(([k, v]) => [k, v === '' ? null : v]));
  let row;
  if (d.id) {
    [row] = await sql`update client_projects set ${Object.keys(given).length ? sql(given) : sql`id = id`} where id = ${d.id} returning id, company_id, name, status`;
    if (!row) throw new Error('This deal does not exist any more');
  } else [row] = await sql`insert into client_projects ${sql({ ...given, status: d.status ?? 'offer', company_id: d.companyId ?? null, created_by: actor.name })} returning id, company_id, name, status`;
  if (Object.keys(extra).length) await sql`update client_projects set details = (select coalesce(jsonb_object_agg(key, value), '{}') from jsonb_each_text(details || ${sql.json(extra)}) where value <> '') where id = ${row.id}`;
  // The money of a deal is counted under its kind.
  if (d.id && d.kind) for (const t of ['payments', 'payment_requests']) await sql`update ${sql(t)} set source = ${`website_${d.kind}`} where project_id = ${d.id} and source in ('website_shopify', 'website_custom')`;
  if (d.status || !d.id) {
    await sql`update client_projects set delivered_at = case when status in ('delivered', 'handed_over') then coalesce(delivered_at, now()) when status in ('offer', 'in_progress', 'review') then null else delivered_at end,
      closed_at = case when status in ('lost', 'handed_over') then coalesce(closed_at, now()) end, handed_over = (status = 'handed_over') where id = ${row.id}`;
    if (row.company_id) await moveLead(row.company_id, row.status);
  }
  await logActivity(actor, `${d.id ? 'changed' : 'added'} deal: ${row.name}${d.status ? `, ${DEAL_STATUS[row.status as DealStatus].toLowerCase()}` : ''}`, 'company', row.company_id ?? undefined);
  return row.id as string;
}
/** The stage of the lead follows its deal, and never goes back. */
async function moveLead(id: string, status: DealStatus) {
  if (status === 'offer') return;
  if (status === 'lost') { await sql`update companies set status = 'lost', updated_at = now() where id = ${id} and not is_client and not exists (select 1 from client_projects where company_id = ${id} and status <> 'lost')`; return; }
  const next = status === 'delivered' || status === 'handed_over' ? 'delivered' : 'in_progress';
  await sql`update companies set status = ${next}, updated_at = now() where id = ${id} and status <> all(${next === 'delivered' ? ['paid_full', 'unsubscribed'] : ['delivered', 'paid_full', 'unsubscribed']})`;
  await markClient(id);
}

const DEAL = () => sql`p.id, p.company_id, c.name company, p.name, p.kind, p.scope, p.price::float price, p.currency, p.deposit::float deposit, to_char(p.due_at, 'YYYY-MM-DD') due, p.status, p.vercel_url live_url, p.repo_url, p.drive_folder_url drive_url, p.notes, p.lost_reason, p.delivered_at, p.created_at, p.details,
  (p.status in ('in_progress', 'review') and p.due_at < (now() at time zone 'Africa/Cairo')::date) late, y.paid, case when p.price > 0 then greatest(p.price::float - y.paid, 0) end "left"`;
const FROM = () => sql`from client_projects p left join companies c on c.id = p.company_id left join lateral (select coalesce(sum(amount), 0)::float paid from payments where project_id = p.id and currency = p.currency) y on true`;
export const dealsFor = async (companyId: string) => (await look`select ${DEAL()} ${FROM()} where p.company_id = ${companyId} order by (p.status = 'lost'), p.created_at desc`) as unknown as Deal[];
export const dealById = async (id: string, onlyFor?: string) => (await look`select ${DEAL()} ${FROM()} where p.id = ${id} ${onlyFor ? sql`and c.assigned_to = ${onlyFor}` : sql``}`)[0] as unknown as Deal | undefined;
/** `onlyFor`: a client builder sees the deals of their own leads. */
export const allDeals = async (onlyFor?: string) => (await look`select ${DEAL()} ${FROM()} where ${onlyFor ? sql`c.assigned_to = ${onlyFor}` : sql`true`} order by (p.status in ('lost', 'handed_over')), p.due_at nulls last, p.created_at desc limit 400`) as unknown as Deal[];

/** For a list of leads (`c` = companies): the demo, and the newest deal with the live site. */
export const siteAndDeal = () => sql`left join lateral (select slug demo_slug, url demo_own, views demo_views from demos where company_id = c.id and status = 'live' order by created_at desc limit 1) dm on true
  left join lateral (select p.id deal_id, p.name deal_name, p.price::float deal_price, p.currency deal_currency, p.status deal_status, p.vercel_url live_url, (select coalesce(sum(amount), 0)::float from payments where project_id = p.id and currency = p.currency) deal_paid
    from client_projects p where p.company_id = c.id order by (p.status = 'lost'), p.created_at desc limit 1) dl on true`;
export const SITE_COLUMNS = () => sql`dm.demo_slug, dm.demo_own, dm.demo_views, dl.deal_name, dl.deal_price, dl.deal_currency, dl.deal_status, dl.deal_paid, dl.live_url, c.website, c.has_website`;
export type SiteAndDeal = { demo_slug: string | null; demo_own: string | null; demo_views: number | null; deal_name: string | null; deal_price: number | null; deal_currency: string | null; deal_status: DealStatus | null; deal_paid: number | null; live_url: string | null; website: string | null; has_website: boolean };

/** A site you built somewhere else, as the demo of this lead. The link in your messages stays /demo/…, so views are still counted. Empty goes back to the built demo. */
export async function ownDemo(companyId: string, url: string, actor: Actor = SYSTEM): Promise<string | null> {
  const to = link(url, 'The demo') || null;
  const [d] = await sql`select id, slug, html, config from demos where company_id = ${companyId} order by created_at desc limit 1`;
  if (!to) {
    if (d && !d.html && !d.config?.brand) await sql`delete from demos where id = ${d.id}`; // it was only this link
    else if (d) await sql`update demos set url = null where id = ${d.id}`;
    return d?.slug ?? null;
  }
  const [c] = await sql`select name from companies where id = ${companyId}`;
  if (!c) throw new Error('This lead does not exist any more');
  const slug = (d?.slug as string) ?? `${slugify(c.name)}-${rand()}`;
  if (d) await sql`update demos set url = ${to}, status = 'live' where id = ${d.id}`;
  else await sql`insert into demos (company_id, slug, url) values (${companyId}, ${slug}, ${to})`;
  await sql`update companies set status = 'demo_ready', updated_at = now() where id = ${companyId} and status in ('new', 'researched')`;
  await logActivity(actor, 'linked an own demo site', 'company', companyId);
  return slug;
}
