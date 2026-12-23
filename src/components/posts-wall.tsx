'use client';
import { useEffect, useState } from 'react';
import { Clapperboard, ExternalLink, Eye, Heart, ImageIcon, MessageCircle } from 'lucide-react';
import { ActionButton } from './action';
import { Card, CardHead, Tag, type Tone } from './ui';
import { Modal } from './modal';
import { analyzePostAction, readMyPostsAction, watchPostAction } from '@/actions/business';
import type { Watched } from '@/lib/agents/watch-post';
import type { Analysis, Level } from '@/lib/post-analysis';

export type Shown = { platform: string; external_id: string; title: string | null; url: string | null; kind: string | null; posted_at: string | Date | null; views: number | null; likes: number | null; comments: number | null; pic: boolean; ratio: number; level: Level };
const NAME: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube' };
const short = (n: number | null) => (n === null ? null : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
const WORD: Record<Level, [string, Tone]> = { best: ['One of the best', 'green'], good: ['Better than usual', 'green'], typical: ['About typical', 'gray'], weak: ['Weaker than usual', 'red'] };
const day = (d: string | Date | null) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Cairo' }) : null);

function Picture({ p, className }: { p: Shown; className?: string }) {
  return p.pic /* eslint-disable-next-line @next/next/no-img-element */
    ? <img src={`/api/picture/${p.platform}/${encodeURIComponent(p.external_id)}`} alt="" loading="lazy" className={className ?? 'h-full w-full object-cover'} />
    : <div className="grid h-full w-full place-items-center text-white/30">{p.kind === 'reel' || p.kind === 'video' ? <Clapperboard className="h-8 w-8" aria-hidden /> : <ImageIcon className="h-8 w-8" aria-hidden />}</div>;
}

/** Press a post: its picture, its numbers, and why it did well or badly. */
function List({ title, items, tone }: { title: string; items?: string[]; tone: string }) {
  return items?.length ? <div><h4 className={`text-xs font-medium ${tone}`}>{title}</h4><ul dir="auto" className="mt-1 list-disc space-y-1 px-5 text-white/85">{items.map((i) => <li key={i}>{i}</li>)}</ul></div> : null;
}
/** Seifo watches the video itself (on the laptop) and says what is good, what is bad, the key points, the hook and what to change. */
function Watching({ p, can }: { p: Shown; can: boolean }) {
  const [w, setW] = useState<Watched | null>(null), [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!can) return;
    let live = true, timer: ReturnType<typeof setTimeout>;
    const look = async (first: boolean) => {
      const r = await watchPostAction(p.platform, p.external_id, !first).catch(() => null);
      if (!live) return;
      if (!r || !r.ok) { setErr(r && !r.ok ? r.error : 'Could not reach the CRM'); return; }
      const s = (r.data as Watched | null) ?? null; setW(s);
      if (!s || s.status === 'running') timer = setTimeout(() => void look(false), 4000);
    };
    void look(true);
    return () => { live = false; clearTimeout(timer); };
  }, [p.platform, p.external_id, can]);
  if (!can) return <p className="mt-5 border-t border-line pt-4 text-xs text-white/55">To let Seifo watch this video and tell you what is good and bad in it, open the CRM app on your laptop and press it there.</p>;
  return (
    <div className="mt-5 space-y-4 border-t border-line pt-4 text-sm" aria-live="polite">
      <h3 className="text-xs font-medium text-brand-400">Seifo watches the video</h3>
      {err ? <p className="text-red-300">{err}</p> : !w || w.status === 'running' ? <p className="text-white/60">Seifo is downloading and watching it. It takes one to two minutes. You can keep this open.</p> : w.status === 'failed' ? <p className="text-red-300">{w.error}</p> : (
        <>
          {w.error && <p className="text-xs text-amber-200">{w.error}</p>}
          <p dir="auto" className="font-medium">{w.summary}{w.score ? <span className="ml-2 text-xs font-normal text-white/60">{w.score}/10</span> : null}</p>
          <List title="Good in it" items={w.good} tone="text-emerald-300" />
          <List title="Bad in it" items={w.bad} tone="text-red-300" />
          <List title="Key points" items={w.keypoints} tone="text-white/60" />
          {w.hook && <div><h4 className="text-xs font-medium text-white/60">The hook, {w.hook.score}/10</h4><p dir="auto" className="mt-1 text-white/85">{w.hook.what}</p>{w.hook.better && <p dir="auto" className="mt-1 text-white/85"><span className="text-brand-400">Better: </span>{w.hook.better}</p>}</div>}
          <List title="Improve next time" items={w.improve} tone="text-brand-400" />
        </>
      )}
    </div>
  );
}

function Detail({ p, onClose, canWatch }: { p: Shown; onClose: () => void; canWatch: boolean }) {
  const [a, setA] = useState<Analysis | null>(null), [err, setErr] = useState<string | null>(null);
  useEffect(() => { let live = true; analyzePostAction(p.platform, p.external_id).then((r) => { if (live) { if (r.ok) setA(r.data as Analysis); else setErr(r.error); } }).catch(() => live && setErr('Could not analyze it now. Try again')); return () => { live = false; }; }, [p.platform, p.external_id]);
  const [word, tone] = WORD[a?.level ?? p.level];
  return (
    <Modal title={`${NAME[p.platform] ?? p.platform}${p.kind === 'reel' ? ' Reel' : ''}`} onClose={onClose}>
      <div className="grid gap-4 sm:grid-cols-[150px_1fr]">
        <div className="aspect-[4/5] overflow-hidden rounded-xl border border-line bg-tint"><Picture p={p} /></div>
        <div className="min-w-0 space-y-2">
          <p dir="auto" className="line-clamp-4 text-sm text-white/90">{p.title || 'No caption'}</p>
          <p className="text-xs text-white/60">{day(p.posted_at)}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-white/70">{short(p.views) && <span className="flex items-center gap-1"><Eye className="h-3.5 w-3.5" aria-hidden />{short(p.views)}</span>}{short(p.likes) && <span className="flex items-center gap-1"><Heart className="h-3.5 w-3.5" aria-hidden />{short(p.likes)}</span>}{short(p.comments) && <span className="flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" aria-hidden />{short(p.comments)}</span>}</div>
          <Tag tone={tone}>{word}</Tag>
          {p.url && <a href={p.url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-xs text-brand-400 hover:underline"><ExternalLink className="h-3.5 w-3.5" aria-hidden />Open where it was posted</a>}
        </div>
      </div>
      <Watching p={p} can={canWatch} />
      <div className="mt-5 border-t border-line pt-4" aria-live="polite">
        {err ? <p className="text-sm text-red-300">{err}</p> : !a ? <p className="text-sm text-white/60">Looking at the numbers…</p> : (
          <div className="space-y-4 text-sm">
            <p dir="auto" className="font-medium">{a.summary}</p>
            <ul className="space-y-1 text-xs text-white/65">{a.facts.map((f) => <li key={f}>{f}</li>)}</ul>
            {a.why.length > 0 && <div><h4 className="text-xs font-medium text-white/60">Why</h4><ul dir="auto" className="mt-1 list-disc space-y-1 px-5 text-white/85">{a.why.map((w) => <li key={w}>{w}</li>)}</ul></div>}
            {a.next.length > 0 && <div><h4 className="text-xs font-medium text-brand-400">Next time</h4><ul dir="auto" className="mt-1 list-disc space-y-1 px-5 text-white/85">{a.next.map((w) => <li key={w}>{w}</li>)}</ul></div>}
            {!a.ai && <p className="text-xs text-white/50">The AI is resting, so only the numbers are shown.</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}

const SORTS = [['new', 'Newest'], ['best', 'Best first'], ['weak', 'Weakest first']] as const;
/** The real posts and reels of your accounts, with their pictures and numbers. Press one to see why it did well or badly. */
export function PostsWall({ posts, platform, canRead, canWatch, hideNav }: { posts: Shown[]; platform?: string; canRead: boolean; canWatch: boolean; /** The page already has the network tabs. */ hideNav?: boolean }) {
  const [open, setOpen] = useState<Shown | null>(null), [sort, setSort] = useState<(typeof SORTS)[number][0]>('new');
  const tabs = [...new Set(posts.map((p) => p.platform))], list = posts.filter((p) => !platform || p.platform === platform);
  const shown = [...list].sort((a, b) => (sort === 'best' ? b.ratio - a.ratio : sort === 'weak' ? a.ratio - b.ratio : +new Date(b.posted_at ?? 0) - +new Date(a.posted_at ?? 0))).slice(0, 60);
  // Each account is judged against its own usual: a Facebook reel with 12 views and an Instagram reel with 2,000 are never put in one race.
  const nets = [...new Set(list.map((p) => p.platform))], each = (f: (rank: Shown[]) => Shown[]) => nets.flatMap((n) => f(list.filter((p) => p.platform === n).sort((a, b) => b.ratio - a.ratio)));
  const top = each((r) => r.filter((p) => p.ratio >= 1).slice(0, 2)), low = each((r) => r.slice(-2).filter((p) => p.ratio < 1).reverse());
  const Mini = ({ p }: { p: Shown }) => <button type="button" onClick={() => setOpen(p)} className="flex min-w-0 items-center gap-3 rounded-lg p-2 text-left hover:bg-tint"><span className="h-12 w-10 shrink-0 overflow-hidden rounded-md border border-line bg-tint"><Picture p={p} /></span><span className="min-w-0 flex-1"><span dir="auto" className="line-clamp-1 text-xs text-white/90">{p.title || 'No caption'}</span><span className="text-[11px] text-white/55">{NAME[p.platform] ?? p.platform}, {p.ratio >= 1 ? `${p.ratio.toFixed(1)}x` : `${Math.round(p.ratio * 100)}% of`} typical</span></span></button>;
  return (
    <Card className="mb-4">
      <CardHead title="Your posts and reels" sub={posts.length ? 'Real numbers from Instagram and Facebook (views, likes, comments, shares, saves). Each post is compared with the usual of its own account. Press one to see why it did well or badly' : 'Nothing was read from your accounts in these dates'} right={canRead ? <ActionButton run={readMyPostsAction}>Read my accounts again</ActionButton> : undefined} />
      {(top.length > 0 || low.length > 0) && (
        <div className="grid gap-4 border-b border-line px-5 py-4 md:grid-cols-2">
          <div><h3 className="mb-1 text-xs font-medium text-emerald-300">Did best</h3>{top.map((p) => <Mini key={p.platform + p.external_id} p={p} />)}{!top.length && <p className="text-xs text-white/50">Nothing is above typical yet</p>}</div>
          <div><h3 className="mb-1 text-xs font-medium text-red-300">Did worst</h3>{low.map((p) => <Mini key={p.platform + p.external_id} p={p} />)}{!low.length && <p className="text-xs text-white/50">Nothing is far below typical</p>}</div>
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line px-5 pt-3 text-sm">
        {hideNav ? <span /> : <nav aria-label="Network" className="flex flex-wrap gap-x-5 gap-y-2">{[['', 'All'], ...tabs.map((t) => [t, NAME[t] ?? t])].map(([k, n]) => <a key={k} href={k ? `?net=${k}` : '?'} className={`-mb-px border-b-2 pb-2 ${(platform ?? '') === k ? 'border-brand-500 text-white' : 'border-transparent text-white/60 hover:text-white'}`}>{n}</a>)}</nav>}
        <div className="flex gap-3 pb-2 text-xs">{SORTS.map(([k, n]) => <button key={k} type="button" onClick={() => setSort(k)} className={sort === k ? 'text-white' : 'text-white/55 hover:text-white'}>{n}</button>)}</div>
      </div>
      {posts.length === 0 ? <p className="px-5 py-8 text-sm text-white/60">Press Read my accounts again. If it stays empty, connect Instagram or Facebook in Connectors, or choose other dates.</p> : (
        <ul className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
          {shown.map((p) => {
            const [word, tone] = WORD[p.level];
            return (
              <li key={`${p.platform}${p.external_id}`}>
                <button type="button" onClick={() => setOpen(p)} className="group block w-full overflow-hidden rounded-xl border border-line bg-surface text-left hover:border-brand-500">
                  <div className="relative aspect-[4/5] bg-tint"><Picture p={p} />
                    <span className="absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5"><Tag tone="blue">{NAME[p.platform] ?? p.platform}{p.kind === 'reel' ? ' Reel' : ''}</Tag></span>
                  </div>
                  <div className="space-y-1.5 p-3"><p dir="auto" className="line-clamp-2 text-xs leading-snug text-white/85">{p.title || 'No caption'}</p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums text-white/60">{short(p.views) && <span className="flex items-center gap-1"><Eye className="h-3 w-3" aria-hidden />{short(p.views)}</span>}{short(p.likes) && <span className="flex items-center gap-1"><Heart className="h-3 w-3" aria-hidden />{short(p.likes)}</span>}{short(p.comments) && <span className="flex items-center gap-1"><MessageCircle className="h-3 w-3" aria-hidden />{short(p.comments)}</span>}{day(p.posted_at) && <span>{day(p.posted_at)}</span>}</div>
                    <Tag tone={tone}>{word}</Tag><p className="text-[10px] text-white/45">{Math.round(p.ratio * 100)}% of your usual {NAME[p.platform] ?? p.platform} post</p></div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {open && <Detail key={open.platform + open.external_id} p={open} canWatch={canWatch} onClose={() => setOpen(null)} />}
    </Card>
  );
}
