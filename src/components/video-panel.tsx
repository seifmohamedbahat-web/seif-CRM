'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { analyzeVideoAction, findVideosAction, postFromVideoAction, socialReportAction } from '@/actions/video';
import type { Analysis } from '@/lib/agents/video';
import type { SocialReport } from '@/lib/agents/social';
import type { VideoFile } from '@/lib/media';
import { ActionButton } from './action';
import { Tag } from './ui';
import { useToast } from './toast';
import { timeAgo } from '@/lib/util';

export type VideoRow = { id: string; name: string; path: string; status: 'running' | 'done' | 'failed'; error: string | null; analysis: Analysis | null; updated_at: string };
const mb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0.1, n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`);

export function VideoPanel({ rows }: { rows: VideoRow[] }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<VideoFile[] | null>(null);
  const [over, setOver] = useState(false);
  const [sending, setSending] = useState<number | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const toast = useToast(), router = useRouter();
  const running = rows.some((r) => r.status === 'running');
  useEffect(() => { if (!running) return; const t = setInterval(() => router.refresh(), 4000); return () => clearInterval(t); }, [running, router]);
  const search = useCallback(async (name: string) => { const r = await findVideosAction(name); if (r.ok) setFound(r.data ?? []); else toast(r.error, false); }, [toast]);
  useEffect(() => { const t = setTimeout(() => void search(q), q ? 300 : 0); return () => clearTimeout(t); }, [q, search]);
  const send = (f?: File | null) => {
    if (!f || sending !== null) return;
    const x = new XMLHttpRequest(); // fetch cannot report upload progress
    x.open('POST', '/api/videos'); x.setRequestHeader('x-file-name', encodeURIComponent(f.name));
    x.upload.onprogress = (e) => { if (e.lengthComputable) setSending(Math.round((e.loaded / e.total) * 100)); };
    x.onloadend = () => { setSending(null); let j: { error?: string } = {}; try { j = JSON.parse(x.responseText); } catch { j = { error: 'The video did not arrive' }; } toast(j.error ?? 'The Content agent is watching it', !j.error); router.refresh(); };
    setSending(0); x.send(f);
  };
  return (
    <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
      <div className="space-y-3">
        <button type="button" onClick={() => pick.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); send(e.dataTransfer.files[0]); }}
          className={`w-full rounded-xl border border-dashed px-4 py-6 text-center text-sm ${over ? 'border-blue-400 bg-blue-500/10' : 'border-white/20 text-white/70 hover:border-white/40'}`}>
          {sending === null ? 'Drop a video here, or click to choose one' : `Copying… ${sending}%`}
        </button>
        <input ref={pick} type="file" accept="video/*,.mkv,.avi" className="hidden" onChange={(e) => { send(e.target.files?.[0]); e.target.value = ''; }} />
        <input className="field" dir="auto" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Or type its name" aria-label="Find a video on this computer" />
        <ul className="max-h-72 divide-y divide-white/[0.06] overflow-y-auto rounded-xl border border-white/[0.08]">
          {found?.map((v) => (
            <li key={v.path} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1" title={v.path}><div dir="auto" className="truncate text-sm">{v.name}</div><div className="text-xs text-white/50">{mb(v.size)}, {timeAgo(v.modified)}</div></div>
              <ActionButton run={() => analyzeVideoAction(v.path)}>Analyze</ActionButton>
            </li>
          ))}
          {found && !found.length && <li className="px-3 py-6 text-center text-xs text-white/55">{q ? 'No video with that name in Downloads, Desktop, Documents, Pictures or Videos.' : 'No videos on this computer yet.'}</li>}
          {!found && <li className="px-3 py-6 text-center text-xs text-white/55">Looking for videos…</li>}
        </ul>
      </div>
      <div className="min-w-0 space-y-3">
        {rows.map((r, i) => <VideoCard key={r.id} r={r} first={i === 0} />)}
        {!rows.length && <p className="rounded-xl border border-white/[0.08] px-4 py-10 text-center text-sm text-white/55">Pick a video. The agent checks it, tells you what to fix and at which second, and writes the captions.</p>}
      </div>
    </div>
  );
}

const POST_TO = ['instagram', 'facebook', 'tiktok', 'youtube'];
const LABEL: Record<string, string> = { tiktok: 'TikTok', youtube: 'YouTube' };
function VideoCard({ r, first }: { r: VideoRow; first: boolean }) {
  const a = r.analysis?.ai;
  const [to, setTo] = useState<string[]>(() => { const best = a?.best_on.filter((p) => POST_TO.includes(p)) ?? []; return best.length ? best : ['instagram']; });
  return (
    <details open={first} className="min-w-0 rounded-xl border border-white/[0.08] bg-[#0b0b0c]">
      <summary className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
        <span dir="auto" className="min-w-0 truncate text-sm font-medium">{r.name}</span>
        {r.status === 'running' ? <span className="flex shrink-0 items-center gap-2 text-xs text-amber-300"><Loader2 className="h-3.5 w-3.5 animate-spin" />Watching</span> : r.status === 'failed' ? <Tag tone="red">Failed</Tag> : <span className="shrink-0 text-xs text-white/60">{a ? `${a.score}/10` : 'Checked'}</span>}
      </summary>
      <div className="space-y-4 border-t border-white/[0.07] p-4 text-sm">
        {r.error && <p className="break-words text-red-200">{r.error}</p>}
        {a && <p dir="auto" className="leading-relaxed">{a.summary}</p>}
        {a && <div><h3 className="mb-1 text-xs text-white/55">The first 3 seconds ({a.hook.score}/10)</h3><p dir="auto">{a.hook.what}</p>{a.hook.better && <p dir="auto" className="mt-1 text-blue-200">{a.hook.better}</p>}</div>}
        {!!a?.fixes.length && <div><h3 className="mb-1.5 text-xs text-white/55">What to fix</h3><ol className="space-y-2">{a.fixes.map((f, i) => <li key={i} className="flex gap-3"><span className="w-10 shrink-0 font-mono text-xs leading-5 text-white/50">{f.at}</span><span dir="auto" className="min-w-0 flex-1">{f.problem} <span className="text-blue-200">{f.fix}</span></span></li>)}</ol></div>}
        {!!a?.good.length && <div><h3 className="mb-1 text-xs text-white/55">What works</h3><ul className="space-y-1">{a.good.map((g, i) => <li key={i} dir="auto">{g}</li>)}</ul></div>}
        {r.analysis && <div><h3 className="mb-1 text-xs text-white/55">Technical check</h3><ul className="space-y-1">{r.analysis.checks.map((c, i) => <li key={i} className={c.ok ? 'text-white/75' : 'text-amber-200'}>{c.text}</li>)}</ul></div>}
        {r.analysis?.note && <p className="text-xs text-amber-200">{r.analysis.note}</p>}
        {a && <p className="text-xs text-white/50">{a.by} {a.heard ? 'watched and listened to the whole video.' : 'looked at pictures from the video. It did not hear the sound; add a Gemini key for that.'}</p>}
        {r.status !== 'running' && (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-3">
            {r.status === 'done' && POST_TO.map((p) => <label key={p} className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs capitalize ${to.includes(p) ? 'border-blue-500/60 bg-blue-500/15 text-blue-200' : 'border-white/10 text-white/60'}`}><input type="checkbox" className="sr-only" checked={to.includes(p)} onChange={() => setTo((x) => (x.includes(p) ? x.filter((y) => y !== p) : [...x, p]))} />{LABEL[p] ?? p}</label>)}
            {r.status === 'done' && <ActionButton className="btn-primary btn-sm" run={() => postFromVideoAction(r.id, to)}>Make a post</ActionButton>}
            <ActionButton run={() => analyzeVideoAction(r.path)}>Analyze again</ActionButton>
          </div>
        )}
      </div>
    </details>
  );
}

export function AccountsPanel({ connected }: { connected: { name: string; on: boolean }[] }) {
  const [rep, setRep] = useState<SocialReport | null>(null);
  const any = connected.some((c) => c.on);
  return (
    <div className="space-y-4 p-5">
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">{connected.map((c) => <li key={c.name} className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${c.on ? 'bg-emerald-400' : 'bg-white/25'}`} />{c.name} <span className="text-white/50">{c.on ? 'connected' : 'not connected'}</span></li>)}</ul>
      <div className="flex flex-wrap gap-2">
        {any && <ActionButton className="btn-primary" run={socialReportAction} onDone={(r) => { if (r.ok) setRep(r.data as SocialReport); }}>Analyze my accounts</ActionButton>}
        {connected.some((c) => !c.on) && <a href="/settings/connections" className="btn-ghost">Connect accounts</a>}
      </div>
      {rep && Object.entries(rep.synced).filter(([, v]) => v.startsWith('failed')).map(([k, v]) => <p key={k} className="text-xs text-amber-200"><span className="capitalize">{LABEL[k] ?? k}</span> {v}</p>)}
      {rep && !rep.accounts.length && <p className="text-sm text-white/60">No posts found on the connected accounts in the last 180 days.</p>}
      {rep?.accounts.map((a) => (
        <div key={a.platform} className="rounded-xl border border-white/[0.08] px-4 py-3 text-sm">
          <div className="flex justify-between gap-3"><b className="font-medium capitalize">{LABEL[a.platform] ?? a.platform}</b><span className="text-white/60">{a.posts} posts</span></div>
          <p className="mt-1 text-white/75">A usual post gets {a.typical.toLocaleString('en-US')} {a.unit}.{a.best && <> The best got {a.best.value.toLocaleString('en-US')}: {a.best.url ? <a className="underline" href={a.best.url} target="_blank" rel="noreferrer" dir="auto">{a.best.title?.slice(0, 80) || 'open it'}</a> : a.best.title}.</>}</p>
          {(a.day || a.hour || a.length) && <p className="mt-1 text-white/75">Does best{a.day && ` on ${a.day}`}{a.hour && `, ${a.hour} Cairo time`}{a.length && `, at a length of ${a.length}`}.</p>}
        </div>
      ))}
      {!!rep?.advice.length && <div><h3 className="mb-2 text-xs text-white/55">What to do next</h3><ul className="space-y-2 text-sm">{rep.advice.map((x, i) => <li key={i} dir="auto">{x}</li>)}</ul></div>}
    </div>
  );
}
