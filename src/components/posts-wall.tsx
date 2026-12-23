import { Clapperboard, Eye, Heart, ImageIcon, MessageCircle } from 'lucide-react';
import { ActionButton } from './action';
import { CardHead, Card, Tag } from './ui';
import { readMyPostsAction } from '@/actions/business';

export type Shown = { platform: string; external_id: string; title: string | null; url: string | null; kind: string | null; posted_at: Date | string | null; views: number | null; likes: number | null; comments: number | null; pic: boolean; picture_url: string | null };
const NAME: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube' };
const short = (n: number | null) => (n === null ? null : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));

/** The real posts and reels of your accounts, with their pictures and numbers. */
export function PostsWall({ posts, platform, canRead }: { posts: Shown[]; platform?: string; canRead: boolean }) {
  const tabs = [...new Set(posts.map((p) => p.platform))];
  return (
    <Card className="mb-4">
      <CardHead title="Your posts and reels" sub={posts.length ? 'Read from your accounts. Press one to open it where it was posted' : 'Nothing was read from your accounts yet'} right={canRead ? <ActionButton run={readMyPostsAction}>Read my accounts again</ActionButton> : undefined} />
      {tabs.length > 1 && <nav aria-label="Network" className="flex flex-wrap gap-x-5 gap-y-2 border-b border-line px-5 pt-3 text-sm">{[['', 'All'], ...tabs.map((t) => [t, NAME[t] ?? t])].map(([k, n]) => <a key={k} href={k ? `?net=${k}` : '?'} className={`-mb-px border-b-2 pb-2 ${(platform ?? '') === k ? 'border-brand-500 text-white' : 'border-transparent text-white/60 hover:text-white'}`}>{n}</a>)}</nav>}
      {posts.length === 0 ? <p className="px-5 py-8 text-sm text-white/60">Press Read my accounts again. If it stays empty, connect Instagram or Facebook in Connectors.</p> : (
        <ul className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
          {posts.filter((p) => !platform || p.platform === platform).slice(0, 36).map((p) => (
            <li key={`${p.platform}${p.external_id}`}>
              <a href={p.url ?? undefined} target="_blank" rel="noreferrer" className="group block overflow-hidden rounded-xl border border-line bg-surface hover:border-brand-500">
                <div className="relative aspect-[4/5] bg-tint">
                  {p.pic ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/api/picture/${p.platform}/${encodeURIComponent(p.external_id)}`} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-white/30">{p.kind === 'reel' || p.kind === 'video' ? <Clapperboard className="h-8 w-8" aria-hidden /> : <ImageIcon className="h-8 w-8" aria-hidden />}</div>}
                  <span className="absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5"><Tag tone="blue">{NAME[p.platform] ?? p.platform}{p.kind === 'reel' ? ' Reel' : ''}</Tag></span>
                </div>
                <div className="space-y-1.5 p-3"><p dir="auto" className="line-clamp-2 text-xs leading-snug text-white/85">{p.title || 'No caption'}</p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/60 tabular-nums">{short(p.views) && <span className="flex items-center gap-1"><Eye className="h-3 w-3" aria-hidden />{short(p.views)}</span>}{short(p.likes) && <span className="flex items-center gap-1"><Heart className="h-3 w-3" aria-hidden />{short(p.likes)}</span>}{short(p.comments) && <span className="flex items-center gap-1"><MessageCircle className="h-3 w-3" aria-hidden />{short(p.comments)}</span>}{p.posted_at && <span>{new Date(p.posted_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' })}</span>}</div></div>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
