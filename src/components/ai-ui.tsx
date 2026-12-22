'use client';
import { useEffect, useRef, useState } from 'react';
import { ActionButton } from './action';
import { Field } from './ui';
import { saveSettingsAction, alwaysListenAction } from '@/actions/admin';
import { VOICES } from '@/lib/hello';
import { forgetLine } from '@/lib/live-client';
import { playHello } from '@/lib/voice-client';
import type { Settings } from '@/lib/settings';

export function AiForm({ ai, voice, computer, voices, local, starts, eleven }: { ai: { model: string | null; note: string | null }; voice: Settings['voice']; computer: Settings['computer']; voices: { id: string; name: string }[]; local: boolean; /** Seifo listens all the time. */ starts: boolean; eleven: string | null }) {
  const [talk, setTalk] = useState(voice.liveVoice), [v, setV] = useState(voice.elevenVoice), sound = useRef<AbortController | null>(null);
  const listen = (who: string) => { sound.current?.abort(); sound.current = new AbortController(); void playHello(who, 'ar-EG', 0, sound.current.signal); };
  useEffect(() => () => sound.current?.abort(), []);
  const save = async () => { const r = await saveSettingsAction('voice', { ...voice, liveVoice: talk, elevenVoice: v }); forgetLine(); return r; };
  const [pc, setPc] = useState(computer.enabled);
  return (
    <div className="divide-y divide-line">
      <div className="space-y-2 p-5">
        <h3 className="text-sm font-semibold">One AI for everything</h3>
        <p className="text-sm">{ai.model ? <>The chat, the voice and every agent work on <b>{ai.model}</b>, on your free Google key.</> : 'No AI is connected yet. Paste your free Gemini key in Connectors.'}</p>
        {ai.note && <p className="text-xs text-amber-200">{ai.note}</p>}
        <p className="text-xs text-muted">500 free answers a day, and 500 more from its spare model. The day starts again at 10:00 in the morning. There is nothing to choose or to pay.</p>
      </div>
      <div className="space-y-4 p-5">
        <div><h3 className="text-sm font-semibold">Talking with Seifo</h3><p className="mt-0.5 max-w-xl text-xs leading-relaxed text-muted">Say “Hey Seif” or «هي سيف» on any page and talk. He answers in the language you speak, and does what you ask. The live voice of Google is free and has no daily limit. On its free plan Google may use what is said to improve its products.</p></div>
        <Field label="His voice in a conversation"><div className="flex gap-2"><select className="field" value={talk} onChange={(e) => { setTalk(e.target.value); listen(e.target.value); }}>{Object.entries(VOICES).map(([id, how]) => <option key={id} value={id}>{id}, {how}</option>)}</select><button type="button" className="btn-ghost shrink-0" onClick={() => listen(talk)}>Listen</button></div></Field>
        <Field label="His voice for a text that is read out" hint={eleven ?? (voices.length ? 'From your ElevenLabs account. When its free credits of the month are used up, Gemini reads instead, for free.' : 'Gemini reads, for free. Connect ElevenLabs for more voices.')}><select className="field" value={v} disabled={!voices.length} onChange={(e) => setV(e.target.value)}><option value="">{voices.length ? 'First voice in the account' : 'Gemini'}</option>{voices.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <ActionButton className="btn-primary btn-sm" run={save}>Save voice</ActionButton>
      </div>
      <div className="space-y-4 p-5">
        <div><h3 className="text-sm font-semibold">Control this computer</h3>{local ? <ul className="mt-1.5 max-w-xl list-disc space-y-1 pl-4 text-xs leading-relaxed text-muted">
          <li>He opens apps, sites and files, switches windows, writes where your cursor is, and changes the volume, the brightness and the music.</li>
          <li>He looks at your screen when you ask what is on it, and uses the mouse and keyboard for a whole task: “in Spotify play Amr Diab”. Then a picture of the screen goes to Google. Move the mouse, or say “stop” / «وقف», and he stops.</li>
          <li>He reads, makes, renames and moves files in Desktop, Documents, Downloads, Pictures and Videos.</li>
          <li>Before he sends, buys or deletes something he asks you. He never touches passwords, bank or wallet windows, or command windows.</li>
        </ul> : <p className="mt-0.5 text-xs text-muted">This works in the app on your own laptop, not in the online copy.</p>}</div>
        <label className="flex cursor-pointer items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-blue-600" checked={pc} onChange={(e) => setPc(e.target.checked)} />Allow it</label>
        <ActionButton className="btn-primary btn-sm" run={() => saveSettingsAction('computer', { enabled: pc })}>Save</ActionButton>
        {local && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-sm"><span className="min-w-0 flex-1">{starts ? 'Seifo is always there: he listens for “Hey Seif” while the CRM is closed, and after you turn the laptop on. The small bar at the top of your desktop is him.' : 'Let Seifo listen for “Hey Seif” all the time, also while the CRM is closed and after you turn the laptop on.'}</span><ActionButton className={starts ? 'btn-ghost btn-sm' : 'btn-primary btn-sm'} run={async () => { const r = await alwaysListenAction(!starts); if (r.ok && starts) new BroadcastChannel('seifo').postMessage({ close: true }); return r; }}>{starts ? 'Only while the CRM is open' : 'Always listen'}</ActionButton></div>}
      </div>
    </div>
  );
}
