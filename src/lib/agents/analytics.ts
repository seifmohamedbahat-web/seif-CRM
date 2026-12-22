import { sql } from '../db';
import { askJson } from '../llm';
import { logActivity, type Actor } from '../activity';
import * as meta from '../integrations/meta';
import * as metricool from '../integrations/metricool';
import { errMsg } from '../util';
import { tiktokStats, tiktokStatus } from '../integrations/tiktok';
import { youtubeStats } from '../integrations/youtube';
import { googleStatus } from '../integrations/google';
import { rangeOf, type Range } from '../range';
import { cohort, conversion, dealStats, followupStats, leadStats, mailStats, meetingStats, moneyStats } from '../stats';
import { consultationStats } from '../consultations';
import { MONEY_FROM } from '../payments';
import { renewsWithin } from '../costs';

/** Daily social snapshot into social_stats, for free: from your own app at the network when there is one, otherwise from Metricool, which also knows the days before. */
export async function syncSocial(actor: Actor): Promise<Record<string, string>> {
  const today = new Date().toISOString().slice(0, 10);
  const out: Record<string, string> = {};
  const save = async (platform: string, v: { followers: number | null; reach?: number | null; posts?: number | null }, raw?: unknown) =>
    sql`insert into social_stats (platform, date, followers, reach, posts_count, raw) values (${platform}, ${today}, ${v.followers}, ${v.reach ?? null}, ${v.posts ?? null}, ${raw ? sql.json(raw as never) : null})
      on conflict (platform, date) do update set followers = excluded.followers, reach = coalesce(excluded.reach, social_stats.reach), posts_count = coalesce(excluded.posts_count, social_stats.posts_count), raw = excluded.raw`;
  if (await meta.metaConfigured()) {
    try { const ig = await meta.instagramStats(); if (ig) { await save('instagram', ig); out.instagram = 'ok'; } } catch (e) { out.instagram = errMsg(e); }
    try { const fb = await meta.facebookStats(); if (fb) { await save('facebook', fb); out.facebook = 'ok'; } } catch (e) { out.facebook = errMsg(e); }
  }
  if ((await googleStatus()).connected) try { const y = await youtubeStats(); if (y) { await save('youtube', y); out.youtube = 'ok'; } } catch (e) { out.youtube = errMsg(e); }
  if ((await tiktokStatus()).connected) try { await save('tiktok', await tiktokStats()); out.tiktok = 'ok'; } catch (e) { out.tiktok = errMsg(e); }
  const mc = await metricool.linked();
  for (const p of ['instagram', 'facebook', 'tiktok']) if (!out[p] && mc[p]) try {
    const days = await metricool.daily(p);
    if (days.length) await sql`insert into social_stats ${sql(days.map((d) => ({ platform: p, ...d })))}
      on conflict (platform, date) do update set followers = coalesce(excluded.followers, social_stats.followers), reach = coalesce(excluded.reach, social_stats.reach)`;
    out[p] = 'ok';
  } catch (e) { out[p] = errMsg(e); }
  await logActivity(actor, 'synced social stats', 'analytics', undefined, out);
  return out;
}

export async function funnel() {
  const [r] = await sql`select
    count(*)::int leads,
    count(*) filter (where exists (select 1 from demos d where d.company_id = c.id))::int demos,
    count(*) filter (where exists (select 1 from messages m where m.company_id = c.id and m.direction = 'out' and m.status = 'sent'))::int sent,
    count(*) filter (where exists (select 1 from messages m where m.company_id = c.id and m.direction = 'in'))::int replies,
    count(*) filter (where exists (select 1 from meetings mt where mt.company_id = c.id))::int meetings,
    count(*) filter (where status in ('deposit_paid','in_progress','delivered','paid_full'))::int deposits
    from companies c`;
  return r as { leads: number; demos: number; sent: number; replies: number; meetings: number; deposits: number };
}

/** The numbers of some days next to the days before them. `money`: only who reads amounts. */
export async function reportFacts(r: Range, money: boolean): Promise<Record<string, unknown>> {
  const before = { ...r, ...r.prev! };
  const [t, was, mail, leads, leadsBefore, meets, calls, follow, m, deals, social] = await Promise.all([cohort(r).then(conversion), cohort(before).then(conversion), mailStats(r), leadStats(r), leadStats(before), meetingStats(r), consultationStats(r), followupStats(r), money ? moneyStats(r) : null, money ? dealStats(r) : null, sql`select platform, followers, date from social_stats where date > now() - interval '8 days' order by date`]);
  const soon = money ? await renewsWithin(7) : [], renews = soon.map((s) => `${s.title}: ${s.amount} ${s.currency}, ${s.next}`);
  const facts = {
    new_leads: leads.added, new_leads_before: leadsBefore.added, leads_written_to: t.contacted, written_to_before: was.contacted, answer_rate: t.replyRate, answer_rate_before: was.replyRate, became_clients: t.clients, messages_sent: mail.sent, answers: mail.answers,
    meetings: meets.booked, meetings_held: meets.held, no_shows: meets.noShow, consultations: calls.booked, followups_late: follow.late,
    ...(m && deals ? { money_in_egp: m.total, money_in_before: m.before, by_source: Object.fromEntries(m.sources.map((s) => [MONEY_FROM[s.source], s.total])), spent_egp: m.spent, profit_egp: m.profit, deals_won: deals.won, still_to_be_paid: deals.left } : {}),
    ...(renews.length && { subscriptions_that_renew_in_the_next_7_days: renews }),
  };
  return { ...facts, social: [...social] };
}

/** The last seven days against the seven before them. */
export async function weeklyReport(money = true): Promise<string> {
  const f = await reportFacts(rangeOf({ range: '7' }), money);
  const ai = await askJson<{ report: string }>(
    'Write a weekly business report in Egyptian Arabic (tech terms in English) for Seif, a freelance web developer. Sections: what improved, what dropped, where the money came from, one concrete thing to do next week. If subscriptions renew soon, always name each one with its date and amount. Max 160 words. Use only the numbers given, and leave out what is zero twice. Return {"report": string}.',
    JSON.stringify(f), 'smart');
  if (ai?.report) return ai.report;
  const renews = (f.subscriptions_that_renew_in_the_next_7_days as string[] | undefined) ?? [];
  return `This week: ${f.new_leads} new leads, ${f.messages_sent} messages sent, ${f.answers} answers, ${f.meetings} meetings${money ? `, ${Math.round(Number(f.money_in_egp ?? 0))} EGP in` : ''}.${renews.length ? ` Renews soon: ${renews.join('; ')}.` : ''}`;
}
