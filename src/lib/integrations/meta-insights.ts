// Everything Meta says about the two accounts, read live. Every number is asked on its own, so one that Meta refuses does not hide the others.
import { jfetch } from './http';
import { creds, G } from './meta';

export type Row = { name: string; value: number };
export type Reading = { name: string; value: number | null };
const DAY = 86400;
const unix = (d: string | null, fallback: number) => (d ? Math.floor(new Date(`${d}T00:00:00Z`).getTime() / 1000) : fallback);
/** Meta reads at most 30 days at a time for most numbers. */
const window = (from: string | null, to: string | null) => {
  const until = Math.min(unix(to, Math.floor(Date.now() / 1000)) + DAY, Math.floor(Date.now() / 1000)), since = Math.max(unix(from, until - 30 * DAY), until - 30 * DAY);
  return { since, until, days: Math.max(1, Math.round((until - since) / DAY)) };
};

type Total = { data?: { name: string; total_value?: { value?: number; breakdowns?: { results?: { dimension_values: string[]; value: number }[] }[] }; values?: { value: number | Record<string, number>; end_time?: string }[] }[] };
const total = async (id: string, token: string, metric: string, w: { since: number; until: number }) => {
  try {
    const j = await jfetch<Total>(`${G}/${id}/insights?metric=${metric}&metric_type=total_value&period=day&since=${w.since}&until=${w.until}&access_token=${token}`);
    return j.data?.[0]?.total_value?.value ?? null;
  } catch { return null; }
};
const breakdown = async (id: string, token: string, by: string): Promise<Row[]> => {
  try {
    const j = await jfetch<Total>(`${G}/${id}/insights?metric=follower_demographics&period=lifetime&metric_type=total_value&breakdown=${by}&access_token=${token}`);
    return (j.data?.[0]?.total_value?.breakdowns?.[0]?.results ?? []).map((r) => ({ name: r.dimension_values.join(' '), value: r.value })).sort((a, b) => b.value - a.value).slice(0, 10);
  } catch { return []; }
};

export const IG_NUMBERS = { views: 'Views of your reels, posts and stories', reach: 'People reached', profile_views: 'Profile visits', accounts_engaged: 'People who did something', total_interactions: 'Likes, comments, shares and saves', website_clicks: 'Taps on your link', likes: 'Likes', comments: 'Comments', shares: 'Shares', saves: 'Saves', replies: 'Story replies', reposts: 'Reposts' } as const;

export async function instagramInsights(from: string | null, to: string | null) {
  const c = await creds();
  if (!c?.igUserId) return null;
  const w = window(from, to);
  const numbers = await Promise.all((Object.keys(IG_NUMBERS) as (keyof typeof IG_NUMBERS)[]).map(async (m): Promise<Reading> => ({ name: m, value: await total(c.igUserId, c.token, m, w) })));
  let series: { day: string; value: number }[] = [];
  try {
    const j = await jfetch<Total>(`${G}/${c.igUserId}/insights?metric=reach&period=day&since=${w.since}&until=${w.until}&access_token=${c.token}`);
    series = (j.data?.[0]?.values ?? []).map((v) => ({ day: String(v.end_time ?? '').slice(0, 10), value: Number(v.value) || 0 }));
  } catch { /* the reach of each day is optional */ }
  const [age, gender, city, country] = await Promise.all(['age', 'gender', 'city', 'country'].map((b) => breakdown(c.igUserId, c.token, b)));
  const followers = await jfetch<{ followers_count?: number }>(`${G}/${c.igUserId}?fields=followers_count&access_token=${c.token}`).then((p) => p.followers_count ?? null).catch(() => null);
  return { days: w.days, numbers, series, followers, audience: { age, gender, city, country } };
}

export const FB_NUMBERS = { page_media_view: 'Views of your posts and reels', page_total_media_view_unique: 'People who saw them', page_post_engagements: 'Reactions, comments and shares', page_views_total: 'Visits to your Page', page_daily_follows_unique: 'New followers' } as const;

export async function facebookInsights(from: string | null, to: string | null) {
  const c = await creds();
  if (!c?.pageId) return null;
  const w = window(from, to);
  const numbers = await Promise.all((Object.keys(FB_NUMBERS) as (keyof typeof FB_NUMBERS)[]).map(async (m): Promise<Reading> => {
    try {
      const j = await jfetch<Total>(`${G}/${c.pageId}/insights?metric=${m}&period=day&since=${w.since}&until=${w.until}&access_token=${c.token}`);
      const v = j.data?.[0]?.values; return { name: m, value: v?.length ? v.reduce((n, x) => n + (typeof x.value === 'number' ? x.value : 0), 0) : null };
    } catch { return { name: m, value: null }; }
  }));
  const followers = await jfetch<{ followers_count?: number }>(`${G}/${c.pageId}?fields=followers_count&access_token=${c.token}`).then((p) => p.followers_count ?? null).catch(() => null);
  return { days: w.days, numbers, followers };
}
