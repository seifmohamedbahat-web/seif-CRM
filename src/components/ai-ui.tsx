'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ActionButton, ActionForm } from './action';
import { Empty, Field, Tag } from './ui';
import { Modal } from './modal';
import { buildLeadDemoAction, buildSiteAction, openFolderAction, stopBuildAction } from '@/actions/ai';
import { saveSettingsAction } from '@/actions/admin';
import type { Settings } from '@/lib/settings';
import type { ModelGroup } from '@/lib/ai-models';
import { timeAgo } from '@/lib/util';

type Models = { groups: ModelGroup[]; current: { chat: string; code: string } };
let loading: Promise<Models> | null = null;
const fetchModels = () => (loading ??= fetch('/api/models').then((r) => { if (!r.ok) throw new Error(); return r.json(); }).catch(() => { loading = null; return { groups: [], current: { chat: '', code: '' } }; }));

/** Every model your connected accounts can use. Empty value = the default for this job. */
export function ModelSelect({ value, onChange, job = 'chat', empty, className = 'field !w-auto !py-1.5 text-xs' }: { value: string; onChange: (v: string) => void; job?: 'chat' | 'code'; empty?: string; className?: string }) {
  const [m, setM] = useState<Models | null>(null);
  useEffect(() => { let on = true; fetchModels().then((x) => on && setM(x)); return () => { on = false; }; }, []);
  const known = !value || !m || m.groups.some((g) => g.models.some((x) => `${g.provider}:${x.id}` === value));
  return (
    <select aria-label="AI model" className={className} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty ?? (m ? `Default: ${m.current[job] || 'no AI key'}` : 'Loading models…')}</option>
      {!known && <option value={value}>{value.split(':').slice(1).join(':')} (not available)</option>}
      {m?.groups.map((g) => <optgroup key={g.provider} label={g.error ? `${g.name}: ${g.error}` : g.name}>{g.models.map((x) => <option key={x.id} value={`${g.provider}:${x.id}`}>{x.label}</option>)}</optgroup>)}
    </select>
  );
}

const CC_MODELS = [['sonnet', 'Sonnet'], ['opus', 'Opus'], ['haiku', 'Haiku'], ['fable', 'Fable']] as const;
const CC_EFFORT = [['low', 'Quick'], ['medium', 'Normal'], ['high', 'Careful'], ['xhigh', 'Very careful']] as const;
export function CodeOptions() {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Claude model"><select name="model" className="field" defaultValue="sonnet">{CC_MODELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      <Field label="Effort"><select name="effort" className="field" defaultValue="medium">{CC_EFFORT.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
    </div>
  );
}

export function NewSite({ ready }: { ready: boolean }) {
  return (
    <ActionForm action={buildSiteAction} className="space-y-4 p-5">
      {!ready && <p className="rounded-lg border border-amber-500/30 px-3 py-2 text-xs text-amber-200">Claude Code was not found. It works when the CRM runs on your own computer with Claude Code installed.</p>}
      <Field label="Site name"><input name="name" className="field" dir="auto" required placeholder="Nile Roofing" /></Field>
      <Field label="What should Claude Code build?"><textarea name="prompt" className="field min-h-[130px]" dir="auto" required placeholder="A four page site for a roofing company in Houston: home, services, projects, contact with a quote form…" /></Field>
      <CodeOptions />
      <button className="btn-primary w-full" disabled={!ready}>Build it</button>
    </ActionForm>
  );
}

export type Build = { id: string; kind: string; name: string; folder: string; model: string; status: string; log: string; result: string | null; created_at: string; session_id: string | null; company_id: string | null };
export function Builds({ builds }: { builds: Build[] }) {
  const router = useRouter();
  const [change, setChange] = useState<Build | null>(null);
  const running = builds.some((b) => b.status === 'running');
  useEffect(() => { if (!running) return; const t = setInterval(() => router.refresh(), 3000); return () => clearInterval(t); }, [running, router]);
  if (!builds.length) return <Empty title="Nothing built yet" sub="Sites are saved on your computer in the Seifo Sites folder." />;
  return (
    <>
      <ul className="divide-y divide-white/[0.06]">
        {builds.map((b) => (
          <li key={b.id} className="space-y-2.5 px-5 py-4">
            <div className="flex items-center justify-between gap-3"><span dir="auto" className="min-w-0 truncate text-sm font-medium">{b.name}</span><Tag tone={b.status === 'done' ? 'green' : b.status === 'failed' ? 'red' : 'amber'}>{b.status === 'running' ? 'Working…' : b.status === 'done' ? 'Ready' : 'Failed'}</Tag></div>
            <div className="text-xs text-white/60">{b.kind === 'demo' ? 'Lead demo' : b.kind === 'task' ? 'Task on this computer' : 'Site'} · {b.model} · {timeAgo(b.created_at)}</div>
            {b.status === 'running' && <pre className="max-h-28 overflow-auto whitespace-pre-wrap rounded-lg bg-white/[0.03] p-3 text-xs text-white/60">{b.log.split('\n').slice(-5).join('\n') || 'Starting Claude Code…'}</pre>}
            {b.status !== 'running' && b.result && <p dir="auto" className={`line-clamp-4 whitespace-pre-wrap text-xs ${b.status === 'failed' ? 'text-red-300' : 'text-white/60'}`}>{b.result}</p>}
            <div className="flex flex-wrap gap-2">
              {b.status === 'running' && <ActionButton run={() => stopBuildAction(b.id)}>Stop</ActionButton>}
              {b.kind !== 'task' && b.status === 'done' && <a className="btn-ghost btn-sm" href={`/preview/${b.id}/index.html`} target="_blank" rel="noreferrer">Open preview</a>}
              {b.status !== 'running' && <button className="btn-ghost btn-sm" onClick={() => setChange(b)}>{b.status === 'failed' ? 'Continue' : 'Ask for a change'}</button>}
              <ActionButton run={() => openFolderAction(b.id)}>Open folder</ActionButton>
            </div>
          </li>
        ))}
      </ul>
      {change && (
        <Modal title={change.name} onClose={() => setChange(null)}>
          <ActionForm action={buildSiteAction} className="space-y-4" onDone={(r) => r.ok && setChange(null)}>
            <input type="hidden" name="build_id" value={change.id} />
            <Field label="What should change?"><textarea name="prompt" className="field min-h-[120px]" dir="auto" required defaultValue={change.status === 'failed' ? 'Continue from where you stopped and finish the work.' : ''} /></Field>
            <CodeOptions />
            <button className="btn-primary w-full">Send to Claude Code</button>
          </ActionForm>
        </Modal>
      )}
    </>
  );
}

export function LeadDemoBuilder({ id, custom, running }: { id: string; custom: boolean; running: boolean }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  useEffect(() => { if (!running) return; const t = setInterval(() => router.refresh(), 4000); return () => clearInterval(t); }, [running, router]);
  if (running) return <Tag tone="amber">Claude Code is building…</Tag>;
  return (
    <>
      <button className="btn-ghost btn-sm" onClick={() => setOpen(true)}>{custom ? 'Change with Claude Code' : 'Build with Claude Code'}</button>
      {open && (
        <Modal title={custom ? 'Change this demo' : 'Build this demo with Claude Code'} onClose={() => setOpen(false)}>
          <ActionForm action={buildLeadDemoAction} className="space-y-4" onDone={(r) => r.ok && setOpen(false)}>
            <input type="hidden" name="company_id" value={id} />
            <Field label={custom ? 'What should change?' : 'Any wishes? (optional)'} hint={custom ? undefined : 'It already gets everything the CRM knows about this business. The public link stays the same.'}><textarea name="prompt" className="field min-h-[100px]" dir="auto" required={custom} placeholder="Dark green, big photos, a WhatsApp button on every section…" /></Field>
            <CodeOptions />
            <button className="btn-primary w-full">{custom ? 'Send to Claude Code' : 'Build it'}</button>
          </ActionForm>
        </Modal>
      )}
    </>
  );
}

const JOBS = [['chat', 'Seifo chat and voice', 'chat'], ['writing', 'Copywriter, lead study, proposals', 'chat'], ['fast', 'Reply classifier', 'chat'], ['code', 'Builder chat (GitHub)', 'code']] as const;
export function AiForm({ ai, voice, computer, voices, code, eleven }: { ai: Settings['ai']; voice: Settings['voice']; computer: Settings['computer']; voices: { id: string; name: string }[]; code: { path: string | null; local: boolean }; eleven: string | null }) {
  const [a, setA] = useState(ai);
  const [v, setV] = useState(voice.elevenVoice);
  const [pc, setPc] = useState(computer.enabled);
  return (
    <div className="divide-y divide-white/[0.07]">
      <div className="space-y-4 p-5">
        <div><h3 className="text-sm font-semibold">Models</h3><p className="mt-0.5 text-xs text-muted">Pick any model from the accounts you connected: Claude, Gemini, ChatGPT and more. You can also switch inside a chat.</p></div>
        <div className="grid gap-3 sm:grid-cols-2">{JOBS.map(([k, label, job]) => <Field key={k} label={label}><ModelSelect className="field" job={job} empty="Default" value={a[k]} onChange={(x) => setA({ ...a, [k]: x })} /></Field>)}</div>
        <ActionButton className="btn-primary btn-sm" run={() => saveSettingsAction('ai', a)}>Save models</ActionButton>
      </div>
      <div className="space-y-4 p-5">
        <div><h3 className="text-sm font-semibold">Claude Code</h3><p className="mt-0.5 text-xs text-muted">Builds sites and lead demos on your computer. {!code.local ? 'Works only when the CRM runs on your computer.' : code.path ? 'Found on this computer.' : 'Not installed on this computer.'}</p></div>
        <label className="flex cursor-pointer items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-blue-600" checked={a.codeOnKey} onChange={(e) => setA({ ...a, codeOnKey: e.target.checked })} /><span>Pay with the Claude API key from Connections<br /><span className="text-xs text-muted">Off: Claude Code uses its own sign-in, for example your Claude subscription.</span></span></label>
        <ActionButton className="btn-primary btn-sm" run={() => saveSettingsAction('ai', a)}>Save</ActionButton>
      </div>
      <div className="space-y-4 p-5">
        <div><h3 className="text-sm font-semibold">Seifo&apos;s voice</h3><p className="mt-0.5 text-xs text-muted">{eleven ?? (voices.length ? 'From your ElevenLabs account.' : 'Connect ElevenLabs for a natural voice. Until then the browser voice is used.')}</p></div>
        {voices.length > 0 && <><Field label="Voice"><select className="field" value={v} onChange={(e) => setV(e.target.value)}><option value="">First voice in the account</option>{voices.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field><ActionButton className="btn-primary btn-sm" run={() => saveSettingsAction('voice', { ...voice, elevenVoice: v })}>Save voice</ActionButton></>}
      </div>
      <div className="space-y-4 p-5">
        <div><h3 className="text-sm font-semibold">Control this computer</h3><p className="mt-0.5 text-xs text-muted">Seifo can open apps, sites and files, find files, change the volume, control music and lock the screen. Opening a file, an unknown site, or working inside a folder waits for your Confirm. It never deletes files or shuts down.</p></div>
        <label className="flex cursor-pointer items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-blue-600" checked={pc} onChange={(e) => setPc(e.target.checked)} />Allow it</label>
        <ActionButton className="btn-primary btn-sm" run={() => saveSettingsAction('computer', { enabled: pc })}>Save</ActionButton>
      </div>
    </div>
  );
}
