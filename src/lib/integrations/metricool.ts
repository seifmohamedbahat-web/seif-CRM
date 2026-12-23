import { look, sql } from '../db';
import { TZ } from '../util';
import { callTool } from './mcp';
import { SERVICES, signinToken } from './signin';

/** The names of the networks, as people write them. */
export const NETWORK: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn', pinterest: 'Pinterest', threads: 'Threads', bluesky: 'Bluesky', x: 'X' };

type Brand = { id: number; label: string; networksData?: Record<string, string | null> };
const tool = async <T>(name: string, args: Record<string, unknown> = {}) => callTool<T>(SERVICES.metricool.mcp, await signinToken('metricool'), name, args);

/** Your first Metricool brand and the networks you connected there, by the names this CRM uses. What it says is remembered for `linked()`. */
export async function brand(): Promise<{ id: string; label: string; networks: string[]; linked: Record<string, string> }> {
  const [b] = (await tool<{ data?: Brand[] }>('getBrandSettings')).data ?? [];
  if (!b) throw new Error('This Metricool account has no brand yet');
  const on = Object.fromEntries(Object.entries(b.networksData ?? {}).flatMap(([k, v]) => (v ? [[k.replace(/(Company)?Data$/, '').toLowerCase().replace('twitter', 'x'), String(v)]] : [])));
  await sql`update integrations set meta = meta || ${sql.json({ brand: String(b.id), linked: on })} where provider = 'signin:metricool'`;
  return { id: String(b.id), label: b.label, networks: Object.keys(on), linked: on };
}
const remembered = async () => (await look`select meta->>'brand' as brand, meta->'linked' as linked from integrations where provider = 'signin:metricool' and status = 'connected' and secret is not null`)[0] as { brand: string | null; linked: Record<string, string> | null } | undefined;
/** Network → name of the account in Metricool. Pages use it, so it asks Metricool only the first time and never waits long. */
export async function linked(): Promise<Record<string, string>> {
  const r = await remembered();
  if (!r || r.linked) return r?.linked ?? {};
  return Promise.race([brand().then((b) => b.linked, () => ({})), new Promise<Record<string, string>>((ok) => setTimeout(ok, 4000, {}))]);
}

type Table = { headers?: { columns: string[]; rowCount: number }[]; rows?: (string | null)[][] };
type Line = Record<string, string | null | undefined>;
/** Metricool's numbers have codes: IG = Instagram, EV = by day, PO = posts, RE = reels. */
async function numbers(metrics: string[], days: number): Promise<Line[]> {
  const at = (ms: number) => `${new Date(ms).toISOString().slice(0, 19)}+00:00`;
  const t = await tool<Table>('getAnalyticsDataByMetrics', { brandId: (await remembered())?.brand ?? (await brand()).id, from: at(Date.now() - days * 864e5), to: at(Date.now()), metrics });
  let i = 0;
  return (t.headers ?? []).flatMap((h) => (t.rows ?? []).slice(i, (i += h.rowCount)).map((row) => Object.fromEntries(h.columns.map((c, n) => [c, row[n]]))));
}
const num = (v?: string | null) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));

/** The free plan has no reach of a Facebook page. Asking for it makes Metricool refuse the followers too. */
const BY_DAY: Record<string, [followers: string, reach?: string]> = { instagram: ['IGEV01', 'IGEV06'], facebook: ['FBEV17'], tiktok: ['TKEV07', 'TKEV11'] };
/** Followers and reach of every day. */
export async function daily(network: string, days = 30) {
  const [f, r] = BY_DAY[network];
  return (await numbers(r ? [f, r] : [f], days)).flatMap((x) => {
    const d = /^(\d{4})(\d\d)(\d\d)/.exec(x.evdate ?? ''), v = { followers: num(x[f]), reach: r ? num(x[r]) : null };
    return d && (v.followers !== null || v.reach !== null) ? [{ date: `${d[1]}-${d[2]}-${d[3]}`, ...v }] : [];
  });
}

type Codes = { kind: string; id: string; at: string; title: string; url: string; picture: string; views: string; likes: string; comments?: string; shares?: string; saves?: string; reach?: string; seconds?: string };
const POSTS: Record<string, Codes[]> = {
  instagram: [
    { kind: 'reel', id: 'IGRE04', at: 'IGRE02', title: 'IGRE03', url: 'IGRE06', picture: 'IGRE05', views: 'IGRE23', likes: 'IGRE10', comments: 'IGRE07', shares: 'IGRE21', saves: 'IGRE12', reach: 'IGRE11' },
    { kind: 'image', id: 'IGPO04', at: 'IGPO02', title: 'IGPO03', url: 'IGPO06', picture: 'IGPO05', views: 'IGPO28', likes: 'IGPO13', comments: 'IGPO08', shares: 'IGPO27', saves: 'IGPO15', reach: 'IGPO14' },
  ],
  facebook: [
    { kind: 'reel', id: 'FBRE03', at: 'FBRE02', title: 'FBRE05', url: 'FBRE06', picture: 'FBRE04', views: 'FBRE10', likes: 'FBRE08', reach: 'FBRE11' },
    { kind: 'post', id: 'FBPO04', at: 'FBPO02', title: 'FBPO03', url: 'FBPO06', picture: 'FBPO05', views: 'FBPO11', likes: 'FBPO13', comments: 'FBPO08', shares: 'FBPO14', reach: 'FBPO12' },
  ],
  tiktok: [{ kind: 'video', id: 'TKPO03', at: 'TKPO02', title: 'TKPO05', url: 'TKPO03', picture: 'TKPO04', views: 'TKPO07', likes: 'TKPO08', comments: 'TKPO09', shares: 'TKPO10', saves: 'TKPO23', reach: 'TKPO11', seconds: 'TKPO06' }],
};
/** The posts of the last half year with their numbers. The times come in UTC. */
export async function posts(network: string, days = 180) {
  const lists = await Promise.all(POSTS[network].map(async (c) => (await numbers([...new Set(Object.values(c).slice(1))], days)).flatMap((x) => {
    const t = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(x[c.at] ?? ''), id = x[c.id], of = (code?: string) => (code ? num(x[code]) : null);
    return t && id ? [{ id, kind: c.kind, at: new Date(`${t[1]}-${t[2]}-${t[3]}T${t[4]}:${t[5]}:${t[6]}Z`), title: x[c.title] ?? '', url: x[c.url] || null, picture_url: /^https:\/\//.test(x[c.picture] ?? '') ? x[c.picture]! : null, views: of(c.views), likes: of(c.likes), comments: of(c.comments), shares: of(c.shares), saves: of(c.saves), reach: of(c.reach), seconds: of(c.seconds) }] : [];
  })));
  return [...new Map(lists.flat().reverse().map((p) => [p.id, p])).values()]; // the first list wins when a post is in both
}

/** Puts a post in Metricool, which publishes it by itself at that time. The files need an address on the internet. */
export async function schedule(b: { id: string }, pl: string, p: { caption: string; title: string; media: string[]; type: string; at: Date }) {
  const network = pl === 'x' ? 'twitter' : pl, video = /\.(mp4|mov|webm)(\?|$)/i.test(p.media[0] ?? '');
  const kind = p.type === 'story' ? 'STORY' : video || p.type === 'reel' ? 'REEL' : 'POST';
  const extra: Record<string, unknown> = { instagram: { type: kind }, facebook: { type: kind }, youtube: { title: p.title.slice(0, 100), type: 'video', privacy: 'public', madeForKids: false }, linkedin: { type: 'post' } };
  const local = p.at.toLocaleString('sv-SE', { timeZone: TZ }).replace(' ', 'T'); // Cairo time, as 2026-01-31T09:00:00
  const info = { autoPublish: true, draft: false, text: p.caption, media: p.media, providers: [{ network }], publicationDate: { dateTime: local, timezone: TZ }, [`${network}Data`]: extra[network] ?? {} };
  return tool('createScheduledPost', { blogId: b.id, date: p.at.toISOString().replace(/\.\d+Z$/, '+00:00'), info: JSON.stringify(info) });
}
