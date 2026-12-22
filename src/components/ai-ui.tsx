'use client';
import { useState } from 'react';
import { ActionButton } from './action';
import { Field } from './ui';
import { saveSettingsAction } from '@/actions/admin';
import type { Settings } from '@/lib/settings';

export function AiForm({ ai, voice, computer, voices, local, eleven }: { ai: { model: string | null; note: string | null }; voice: Settings['voice']; computer: Settings['computer']; voices: { id: string; name: string }[]; local: boolean; eleven: string | null }) {
  const [v, setV] = useState(voice.elevenVoice);
  const [pc, setPc] = useState(computer.enabled);
  return (
    <div className="divide-y divide-white/[0.07]">
      <div className="space-y-2 p-5">
        <h3 className="text-sm font-semibold">One AI for everything</h3>
        <p className="text-sm">{ai.model ? <>The chat, the voice and every agent work on <b>{ai.model}</b>, on your free Google key.</> : 'No AI is connected yet. Paste your free Gemini key in Connections.'}</p>
        {ai.note && <p className="text-xs text-amber-200">{ai.note}</p>}
        <p className="text-xs text-muted">500 free answers a day, and 500 more from its spare model. The day starts again at 10:00 in the morning. There is nothing to choose or to pay.</p>
      </div>
      <div className="space-y-4 p-5">
        <div><h3 className="text-sm font-semibold">Seifo&apos;s voice</h3><p className="mt-0.5 text-xs text-muted">{eleven ?? (voices.length ? 'From your ElevenLabs account. When its free credits of the month are used up, Gemini speaks instead, for free.' : 'Connect ElevenLabs for the most natural voice. Until then Gemini speaks, for free.')}</p></div>
        {voices.length > 0 && <><Field label="Voice"><select className="field" value={v} onChange={(e) => setV(e.target.value)}><option value="">First voice in the account</option>{voices.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field><ActionButton className="btn-primary btn-sm" run={() => saveSettingsAction('voice', { ...voice, elevenVoice: v })}>Save voice</ActionButton></>}
      </div>
      <div className="space-y-4 p-5">
        <div><h3 className="text-sm font-semibold">Control this computer</h3><p className="mt-0.5 text-xs text-muted">{local ? 'Seifo can open apps, sites and files, find files, change the volume, control music and lock the screen. Opening a file or an unknown site waits for your Confirm. It never deletes files or shuts down.' : 'This works in the app on your own laptop, not in the online copy.'}</p></div>
        <label className="flex cursor-pointer items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-blue-600" checked={pc} onChange={(e) => setPc(e.target.checked)} />Allow it</label>
        <ActionButton className="btn-primary btn-sm" run={() => saveSettingsAction('computer', { enabled: pc })}>Save</ActionButton>
      </div>
    </div>
  );
}
