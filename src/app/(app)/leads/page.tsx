import Link from 'next/link';
import { AtSign, Briefcase, Mail, MessageCircle, Phone, Search } from 'lucide-react';
import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { Card, Delta, Empty, PageHeader, Stat, Stats, Tag, StatusTag, STATUS_LABEL } from '@/components/ui';
import { AddLead } from '@/components/lead-forms';
import { ScrapeLeads } from '@/components/scrape';
import { ActionButton } from '@/components/action';
import { leadsToSheetAction } from '@/actions/ai';
import { googleStatus } from '@/lib/integrations/google';
import { has } from '@/lib/env';
import { timeAgo, cn } from '@/lib/util';
import { SITE_COLUMNS, siteAndDeal, type SiteAndDeal } from '@/lib/deals';
import { SiteLinks } from '@/components/site-links';
import { rangeOf } from '@/lib/range';
import { cohort, conversion, leadStats } from '@/lib/stats';

export const metadata = { title: 'Leads' };
const STATUSES = ['new', 'researched', 'demo_ready', 'contacted', 'followup_1', 'followup_2', 'replied', 'meeting_booked', 'meeting_confirmed', 'deposit_paid', 'in_progress', 'delivered', 'paid_full', 'lost', 'unsubscribed'];
const PAGE = 40;
const CH = { email: Mail, instagram: AtSign, whatsapp: MessageCircle, linkedin: Briefcase } as const;

export default async function Leads({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; country?: string; industry?: string; sort?: string; page?: string }> }) {
  const u = await pageAccess('leads', 'view');
  const sp = await searchParams;
  const q = `%${sp.q ?? ''}%`;
  const page = Math.max(1, Number(sp.page) || 1);
  const sort = sp.sort === 'new' ? sql`c.created_at desc` : sp.sort === 'name' ? sql`c.name asc` : sql`c.score desc, c.created_at desc`;
  const scope = u.role === 'client_builder';
  const where = sql`(c.name ilike ${q} or c.industry ilike ${q} or c.city ilike ${q} or c.instagram ilike ${q}) and (${sp.status ?? null}::text is null or c.status = ${sp.status ?? null})
    and (${sp.country ?? null}::text is null or c.country = ${sp.country ?? null}) and (${sp.industry ?? null}::text is null or c.industry = ${sp.industry ?? null}) and (${!scope} or c.assigned_to = ${u.id})`;
  const month = rangeOf({ range: '30' });
  const [n, was, t, rows, counts, [total], countries, industries] = await Promise.all([
    scope ? null : leadStats(month), scope ? null : leadStats({ ...month, ...month.prev! }), scope ? null : cohort(month).then(conversion),
    sql`select c.id, c.name, c.industry, c.city, c.country, c.status, c.channel_pref, c.score, c.instagram, c.phone, c.created_at,
      (select email from contacts where company_id = c.id and email is not null limit 1) email, ${SITE_COLUMNS()}
      from companies c ${siteAndDeal()} where ${where} order by ${sort} limit ${PAGE} offset ${(page - 1) * PAGE}`,
    sql`select status, count(*)::int n from companies c where ${scope ? sql`c.assigned_to = ${u.id}` : sql`true`} group by status`,
    sql`select count(*)::int n from companies c where ${where}`,
    sql`select distinct country from companies where country is not null order by 1`,
    sql`select industry, count(*)::int n from companies where industry is not null group by 1 order by n desc limit 25`,
  ]);
  const cnt = Object.fromEntries(counts.map((c) => [c.status, c.n]));
  const qs = (o: Record<string, string | undefined>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries({ ...sp, page: undefined, ...o })) if (v) p.set(k, v); const s = p.toString(); return s ? `?${s}` : ''; };
  const pages = Math.ceil(total.n / PAGE);

  return (
    <>
      <PageHeader title="Leads" sub="Businesses without a website, found by the research agents or added by hand. Leads are never deleted. Mark them lost instead."
        actions={can(u.role, 'leads', 'edit') ? <>{can(u.role, 'leads', 'full') && (await googleStatus()).connected && <ActionButton run={leadsToSheetAction}>Send to Google Sheets</ActionButton>}<AddLead />{can(u.role, 'agents', 'edit') && <ScrapeLeads ready={has('APIFY_TOKEN')} />}</> : undefined} />

      {n && was && t && (
        <Stats className="mb-5">
          <Stat label="New in 30 days" value={n.added} delta={<Delta now={n.added} before={was.added} than="the 30 days before" />} hint={`${n.all} in total`} />
          <Stat label="With an email" value={`${n.withEmail}%`} hint={`${n.withPhone}% with a phone, of the new ones`} />
          <Stat label="Without a website" value={`${n.noSite}%`} hint="Of the new ones" />
          <Stat label="Answered in 30 days" value={`${t.replyRate}%`} hint={<Link href="/analytics?tab=outreach" className="hover:text-white">{t.replied} of {t.contacted} leads you wrote to</Link>} />
        </Stats>
      )}
      <div className="mb-4 flex flex-wrap gap-x-5 gap-y-2 border-b border-white/10 text-sm" aria-label="Filter by stage">
        <Link href={`/leads${qs({ status: undefined })}`} className={cn('-mb-px border-b-2 pb-2', !sp.status ? 'border-brand-500 text-white' : 'border-transparent text-white/60 hover:text-white')}>All</Link>
        {STATUSES.filter((s) => cnt[s]).map((s) => (
          <Link key={s} href={`/leads${qs({ status: s })}`} className={cn('-mb-px border-b-2 pb-2', sp.status === s ? 'border-brand-500 text-white' : 'border-transparent text-white/60 hover:text-white')}>
            {STATUS_LABEL(s)} <span className="ml-1.5 font-mono text-white/60">{cnt[s]}</span>
          </Link>
        ))}
      </div>

      <Card>
        <form className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] p-3" method="get">
          <div className="relative min-w-[200px] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/60" /><input name="q" defaultValue={sp.q} placeholder="Search name, industry, city, @instagram…" className="field !pl-9" /></div>
          {sp.status && <input type="hidden" name="status" value={sp.status} />}
          <select name="country" defaultValue={sp.country ?? ''} className="field !w-auto"><option value="">Country</option>{countries.map((c) => <option key={c.country} value={c.country}>{c.country}</option>)}</select>
          <select name="industry" defaultValue={sp.industry ?? ''} className="field !w-auto max-w-[180px]"><option value="">Industry</option>{industries.map((c) => <option key={c.industry} value={c.industry}>{c.industry} ({c.n})</option>)}</select>
          <select name="sort" defaultValue={sp.sort ?? ''} className="field !w-auto"><option value="">Best score</option><option value="new">Newest</option><option value="name">Name A–Z</option></select>
          <button className="btn-ghost">Apply</button>
        </form>

        {rows.length === 0 ? (
          <Empty title="No leads match" sub="Press Scrape leads above, import a CSV, or add one by hand." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead><tr className="border-b border-white/[0.07]"><th className="th">Business</th><th className="th">Stage</th><th className="th">Channel</th><th className="th">Score</th><th className="th">Demo, website and deal</th><th className="th">Added</th></tr></thead>
              <tbody className="divide-y divide-white/[0.05]">
                {rows.map((r) => {
                  const Icon = CH[r.channel_pref as keyof typeof CH] ?? Mail;
                  return (
                    <tr key={r.id} className="transition hover:bg-white/[0.025]">
                      <td className="td"><Link href={`/leads/${r.id}`} className="block"><div className="font-semibold">{r.name}</div><div className="mt-0.5 text-xs text-white/60">{[r.industry, r.city].filter(Boolean).join(' · ') || '—'}</div></Link></td>
                      <td className="td"><StatusTag status={r.status} /></td>
                      <td className="td"><span className="inline-flex items-center gap-2 text-xs text-white/60"><Icon className="h-3.5 w-3.5 text-blue-400" />{r.email ? 'email' : r.channel_pref === 'linkedin' ? 'LinkedIn' : r.instagram ? '@' + r.instagram : r.phone ? <><Phone className="h-3 w-3" />phone</> : <span className="text-white/60">none</span>}</span></td>
                      <td className="td"><div className="flex items-center gap-2"><span className="h-1.5 w-14 overflow-hidden rounded-full bg-white/[0.07]"><span className="block h-full rounded-full bg-[#3987e5]" style={{ width: `${r.score}%` }} /></span><span className="font-mono text-xs tabular-nums text-white/60">{r.score}</span></div></td>
                      <td className="td"><SiteLinks s={r as unknown as SiteAndDeal} price={can(u.role, 'money', 'full')} /></td>
                      <td className="td text-xs text-white/60">{timeAgo(r.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-white/[0.07] px-4 py-3 text-xs text-white/60">
          <span className="font-mono">{total.n} lead{total.n === 1 ? '' : 's'}</span>
          {pages > 1 && <div className="flex items-center gap-2">{page > 1 && <Link className="btn-ghost btn-sm" href={`/leads${qs({ page: String(page - 1) })}`}>Prev</Link>}<span className="font-mono">{page} / {pages}</span>{page < pages && <Link className="btn-ghost btn-sm" href={`/leads${qs({ page: String(page + 1) })}`}>Next</Link>}</div>}
        </div>
      </Card>
      <p className="mt-3 text-xs text-white/60"><Tag tone="gray">tip</Tag> Score = no website +30, email +20, phone +10, Instagram +10, strong reviews +20, demo views raise it.</p>
    </>
  );
}
