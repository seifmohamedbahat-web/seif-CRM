import { TZ } from '../util';
import { callTool } from './mcp';
import { SERVICES, signinToken } from './signin';

type Brand = { id: number; label: string; networksData?: Record<string, string | null> };
const tool = async <T>(name: string, args: Record<string, unknown> = {}) => callTool<T>(SERVICES.metricool.mcp, await signinToken('metricool'), name, args);

/** Your first Metricool brand and the networks you connected there, by the names this CRM uses. */
export async function brand(): Promise<{ id: string; label: string; networks: string[] }> {
  const [b] = (await tool<{ data?: Brand[] }>('getBrandSettings')).data ?? [];
  if (!b) throw new Error('This Metricool account has no brand yet');
  return { id: String(b.id), label: b.label, networks: Object.entries(b.networksData ?? {}).filter(([, v]) => v).map(([k]) => k.replace(/(Company)?Data$/, '').toLowerCase().replace('twitter', 'x')) };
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
