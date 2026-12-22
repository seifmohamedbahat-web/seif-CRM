import { sql } from '../db';
import { askJson } from '../llm';
import { env, has, signedIn } from '../env';
import { logActivity, type Actor } from '../activity';
import * as meta from '../integrations/meta';
import { connectors as windsorConnectors, fetchConnector } from '../integrations/windsor';
import { errMsg } from '../util';
import { tiktokStats, tiktokStatus } from '../integrations/tiktok';
import { youtubeStats } from '../integrations/youtube';
import { googleStatus } from '../integrations/google';

/** Daily social snapshot into social_stats. Meta direct (free) + Windsor.ai for TikTok / others. */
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
  const tiktok = (await tiktokStatus()).connected;
  if (tiktok) try { await save('tiktok', await tiktokStats()); out.tiktok = 'ok'; } catch (e) { out.tiktok = errMsg(e); }
  if (signedIn().has('WINDSOR_API_KEY')) {
    // The connected accounts themselves say which networks there are to read.
    const on = await windsorConnectors().catch(() => []);
    const from = async (platform: 'instagram' | 'facebook', connector: string, followers: string, reach: string, posts?: string) => {
      if (out[platform] === 'ok' || !on.some((c) => c.id === connector && c.accounts.length)) return;
      try {
        const rows = await fetchConnector(connector, ['date', followers, reach, posts].filter(Boolean).join(','), 'last_7dT');
        const last = (k?: string) => { const v = k && rows.findLast((r) => r[k] !== null && r[k] !== undefined)?.[k]; return v === undefined || v === '' ? null : Number(v); };
        await save(platform, { followers: last(followers), reach: last(reach), posts: last(posts) }, rows); out[platform] = 'ok';
      } catch (e) { out[platform] = errMsg(e); }
    };
    await from('instagram', 'instagram', 'followers_count', 'reach', 'media_count');
    await from('facebook', 'facebook_organic', 'page_follows', 'page_total_media_view_unique');
  }
  if (has('WINDSOR_API_KEY') && !tiktok) {
    try {
      const rows = await fetchConnector(env('WINDSOR_TIKTOK_CONNECTOR') || 'tiktok_organic', env('WINDSOR_TIKTOK_FIELDS') || 'date,followers_count,video_views,likes');
      const last = rows.at(-1) as Record<string, number> | undefined;
      if (last) { await save('tiktok', { followers: Number(last.followers_count ?? 0) || null, reach: Number(last.video_views ?? 0) || null }, rows.slice(-7)); out.tiktok = 'ok'; }
    } catch (e) { out.tiktok = errMsg(e); }
  }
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

export async function weeklyReport(): Promise<string> {
  const [m] = await sql`select
    (select count(*)::int from companies where created_at > now() - interval '7 days') new_leads,
    (select count(*)::int from messages where direction = 'out' and status = 'sent' and sent_at > now() - interval '7 days') sent,
    (select count(*)::int from messages where direction = 'in' and created_at > now() - interval '7 days') replies,
    (select count(*)::int from meetings where created_at > now() - interval '7 days') meetings,
    (select coalesce(sum(views),0)::int from demos) demo_views,
    (select coalesce(sum(amount),0)::int from payments where paid_at > now() - interval '7 days') revenue`;
  const social = await sql`select platform, followers, date from social_stats where date > now() - interval '8 days' order by date`;
  const ai = await askJson<{ report: string }>(
    'Write a weekly business report in Egyptian Arabic (tech terms in English) for Seif, a freelance web developer. Sections: what improved, what dropped, one concrete thing to change next week. Max 140 words. Use only the numbers given. Return {"report": string}.',
    JSON.stringify({ metrics: m, social }), 'smart');
  if (ai?.report) return ai.report;
  return `This week: ${m.new_leads} new leads, ${m.sent} emails sent, ${m.replies} replies, ${m.meetings} meetings booked, revenue ${m.revenue} EGP. Demo views (all-time): ${m.demo_views}.`;
}
