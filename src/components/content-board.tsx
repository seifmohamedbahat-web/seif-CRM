'use client';
import { useState } from 'react';
import { Check, Copy, Rocket, Save, X } from 'lucide-react';
import { ActionButton, ActionForm } from './action';
import { Field, Tag } from './ui';
import { useToast } from './toast';
import { createPostAction, postStatusAction, publishPostAction, updatePostAction } from '@/actions/crm';

const PLATFORMS = ['instagram', 'facebook', 'tiktok', 'linkedin', 'x', 'youtube'];
export type PostRow = { id: string; type: string; idea: string; captions: Record<string, string>; script: string | null; media_urls: string[]; platforms: string[]; status: string; scheduled_at: string | null; publish_result: Record<string, string> | null; note: string | null; video_id?: string | null; video?: string | null };

export function NewPost() {
  const [pl, setPl] = useState<string[]>(['instagram']);
  return (
    <ActionForm action={createPostAction} className="space-y-4 p-5">
      <Field label="Idea"><textarea name="idea" className="field min-h-[84px]" dir="auto" required placeholder="e.g. Before/after: a Shopify store for a local brand. What changed" /></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Type"><select name="type" className="field"><option value="post">Post</option><option value="carousel">Carousel</option><option value="story">Story</option><option value="reel">Reel</option></select></Field><Field label="Language"><select name="lang" className="field"><option value="ar-eg">Egyptian Arabic</option><option value="en">English</option></select></Field></div>
      <Field label="Platforms"><div className="flex flex-wrap gap-1.5">{PLATFORMS.map((p) => <label key={p} className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition ${pl.includes(p) ? 'border-blue-500/60 bg-blue-500/15 text-blue-200' : 'border-white/10 text-white/60'}`}><input type="checkbox" className="sr-only" name="platforms" value={p} checked={pl.includes(p)} onChange={() => setPl((x) => (x.includes(p) ? x.filter((y) => y !== p) : [...x, p]))} />{p}</label>)}</div></Field>
      <Field label="Media URL(s)" hint="Public link to the image/video (needed for direct Instagram publishing). One per line."><textarea name="media" className="field min-h-[56px]" dir="ltr" placeholder="https://…" /></Field>
      <Field label="Schedule (optional)"><input type="datetime-local" name="scheduled_at" className="field" /></Field>
      <button className="btn-primary w-full">Write captions</button>
    </ActionForm>
  );
}

export function PostCard({ p, canPublish }: { p: PostRow; canPublish: boolean }) {
  const [open, setOpen] = useState(false);
  const [caps, setCaps] = useState(p.captions);
  const [media, setMedia] = useState((p.media_urls ?? []).join('\n'));
  const toast = useToast();
  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#0b0b0c] p-3.5">
      <button className="w-full text-left" onClick={() => setOpen((o) => !o)}>
        <div className="flex items-center gap-1.5"><Tag tone="blue">{p.type}</Tag>{p.platforms.map((x) => <Tag key={x} tone="gray">{x}</Tag>)}</div>
        <p dir="auto" className="mt-2 line-clamp-2 text-[13px] font-medium">{p.idea}</p>
      </button>
      {open && (
        <div className="mt-3 space-y-3 border-t border-white/[0.07] pt-3">
          {p.platforms.map((pl) => (
            <div key={pl}><div className="mb-1 flex items-center justify-between"><span className="text-xs text-white/60">{pl}</span><button className="text-white/60 hover:text-white" onClick={() => { navigator.clipboard?.writeText(caps[pl] ?? ''); toast('Caption copied'); }} aria-label={`Copy ${pl} caption`}><Copy className="h-3 w-3" /></button></div><textarea dir="auto" className="field min-h-[100px] text-xs leading-relaxed" value={caps[pl] ?? ''} onChange={(e) => setCaps({ ...caps, [pl]: e.target.value })} /></div>
          ))}
          {p.script && <div><div className="mb-1 text-xs text-white/60">Reel script</div><pre dir="auto" className="whitespace-pre-wrap rounded-lg bg-white/[0.03] p-2.5 text-xs text-white/60">{p.script}</pre></div>}
          {p.video_id ? <p dir="auto" className="text-xs text-white/60">Video: {p.video ?? 'removed'}</p> : <Field label="Media URLs"><textarea className="field min-h-[50px] text-xs" dir="ltr" value={media} onChange={(e) => setMedia(e.target.value)} /></Field>}
          {p.publish_result && <ul className="space-y-1 text-xs text-white/60">{Object.entries(p.publish_result).map(([k, v]) => <li key={k}><b className="capitalize text-white/70">{k}</b>: {v}</li>)}</ul>}
          <div className="flex flex-wrap gap-2">
            <ActionButton run={() => updatePostAction(p.id, caps, media)}><Save className="h-3.5 w-3.5" />Save</ActionButton>
            {p.status === 'written' && <ActionButton run={() => postStatusAction(p.id, 'designed')}>Mark designed</ActionButton>}
            {(p.status === 'written' || p.status === 'designed') && <ActionButton className="btn-primary btn-sm" run={() => postStatusAction(p.id, 'approved')}><Check className="h-3.5 w-3.5" />Approve</ActionButton>}
            {p.status === 'approved' && canPublish && <ActionButton className="btn-primary btn-sm" confirm="Publish this post to the selected platforms?" run={() => publishPostAction(p.id)}><Rocket className="h-3.5 w-3.5" />Publish</ActionButton>}
            {p.status === 'approved' && <ActionButton run={() => postStatusAction(p.id, 'published')} title="Use after posting by hand">Mark posted</ActionButton>}
            {p.status !== 'published' && <ActionButton className="btn-danger btn-sm" run={() => postStatusAction(p.id, 'rejected')}><X className="h-3.5 w-3.5" />Reject</ActionButton>}
          </div>
        </div>
      )}
    </div>
  );
}
