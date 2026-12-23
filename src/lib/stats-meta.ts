// Instagram and Facebook side by side, from the posts that are saved in the CRM: no call to Meta, so it is always there.
import { look as sql } from './db';
import { within } from './period';
import type { Range } from './range';
import { TZ } from './util';

type Slice = { name: string; value: number };
const VIEWS = sql`coalesce(views, reach, 0)`;
export async function metaCompare(r: Range, one?: 'instagram' | 'facebook') {
  const only = sql`(${one ?? null}::text is null or platform = ${one ?? null})`;
  const [nets, kinds, days, hours] = await Promise.all([
    sql`select platform, count(*)::int posts, coalesce(sum(${VIEWS}), 0)::float views, coalesce(sum(likes), 0)::float likes, coalesce(sum(comments), 0)::float comments, coalesce(sum(shares), 0)::float shares, coalesce(sum(saves), 0)::float saves
      from social_posts where platform in ('instagram', 'facebook') and ${only} and ${within('posted_at', r)} group by 1`,
    sql`select platform, coalesce(kind, 'post') kind, count(*)::int posts, coalesce(avg(${VIEWS}), 0)::float avg from social_posts where platform in ('instagram', 'facebook') and ${only} and ${within('posted_at', r)} group by 1, 2 order by 4 desc`,
    sql`select extract(dow from posted_at at time zone ${TZ})::int d, count(*)::int posts, coalesce(avg(${VIEWS}), 0)::float avg from social_posts where platform in ('instagram', 'facebook') and ${only} and ${within('posted_at', r)} group by 1`,
    sql`select extract(hour from posted_at at time zone ${TZ})::int h, count(*)::int posts, coalesce(avg(${VIEWS}), 0)::float avg from social_posts where platform in ('instagram', 'facebook') and ${only} and ${within('posted_at', r)} group by 1`,
  ]);
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const net = (p: string) => (nets.find((x) => x.platform === p) as unknown as { posts: number; views: number; likes: number; comments: number; shares: number; saves: number } | undefined) ?? { posts: 0, views: 0, likes: 0, comments: 0, shares: 0, saves: 0 };
  const hourName = (h: number) => `${String(h).padStart(2, '0')}:00`;
  return {
    instagram: net('instagram'), facebook: net('facebook'),
    kinds: kinds.map((k) => ({ name: `${k.platform === 'instagram' ? 'Instagram' : 'Facebook'} ${String(k.kind).toLowerCase()}, ${k.posts} ${k.posts === 1 ? 'post' : 'posts'}`, value: Math.round(Number(k.avg)) })) as Slice[],
    weekdays: days.sort((a, b) => Number(b.avg) - Number(a.avg)).map((d) => ({ name: `${DAYS[Number(d.d)]}, ${d.posts} ${d.posts === 1 ? 'post' : 'posts'}`, value: Math.round(Number(d.avg)) })) as Slice[],
    hours: hours.filter((h) => Number(h.posts) > 0).sort((a, b) => Number(b.avg) - Number(a.avg)).slice(0, 6).map((h) => ({ name: `${hourName(Number(h.h))}, ${h.posts} ${h.posts === 1 ? 'post' : 'posts'}`, value: Math.round(Number(h.avg)) })) as Slice[],
  };
}
