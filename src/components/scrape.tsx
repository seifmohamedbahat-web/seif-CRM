'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ActionButton } from './action';
import { Field } from './ui';
import { Modal } from './modal';
import { runResearchAction } from '@/actions/crm';
import type { LeadMode } from '@/lib/settings';

const SOURCES: { k: LeadMode; name: string; sub: string; note: string }[] = [
  { k: 'email', name: 'Email leads', sub: 'Google Business Profiles', note: 'Keeps only businesses with no website. Google gives the phone; the email comes from their Facebook page when they have one. Leads with no email get a WhatsApp draft.' },
  { k: 'instagram', name: 'Instagram leads', sub: 'Business accounts', note: 'Keeps accounts with no real website in the bio, with their username. The messages are drafts you send by hand.' },
  { k: 'linkedin', name: 'LinkedIn leads', sub: 'Company pages', note: 'Keeps companies with no website on their page. Most companies there have one, so expect fewer results. The messages are drafts you send by hand.' },
];
const NICHES = [['Plumbers', 'plumber'], ['Roofing', 'roofing company'], ['Interior design', 'interior design company'], ['Real estate', 'real estate company'], ['Landscapers', 'landscaper']] as const;
const COUNTRIES = ['United States', 'Canada', 'Egypt', 'United Arab Emirates', 'Saudi Arabia', 'United Kingdom'];

export function ScrapeForm({ ready, onStarted }: { ready: boolean; onStarted?: () => void }) {
  const [mode, setMode] = useState<LeadMode>('email');
  const [niches, setNiches] = useState<string[]>(['plumber']);
  const [other, setOther] = useState('');
  const [country, setCountry] = useState('United States');
  const [place, setPlace] = useState('');
  const [max, setMax] = useState(30);
  const [write, setWrite] = useState(true);
  const src = SOURCES.find((s) => s.k === mode)!;
  const all = [...niches, ...other.split(',').map((x) => x.trim()).filter(Boolean)];
  const location = [place.trim(), country].filter(Boolean).join(', ');
  return (
    <div className="space-y-5">
      {!ready && <p className="rounded-lg border border-amber-500/30 px-3 py-2 text-xs text-amber-200">Lead search runs on Apify. <Link href="/settings/connections" className="underline">Connect Apify</Link> first; it has free monthly credit.</p>}
      <fieldset>
        <legend className="mb-1.5 text-xs text-white/65">What kind of leads?</legend>
        <div className="grid grid-cols-3 gap-2">
          {SOURCES.map((s) => (
            <label key={s.k} className={`cursor-pointer rounded-lg border p-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-blue-400 ${mode === s.k ? 'border-blue-500/60 bg-blue-500/10' : 'border-white/10 hover:border-white/25'}`}>
              <input type="radio" name="source" className="sr-only" checked={mode === s.k} onChange={() => setMode(s.k)} />
              <span className="block text-sm font-medium">{s.name}</span><span className="mt-0.5 block text-xs text-white/60">{s.sub}</span>
            </label>
          ))}
        </div>
        <p className="mt-2 text-xs leading-relaxed text-white/60">{src.note}</p>
      </fieldset>
      <fieldset>
        <legend className="mb-1.5 text-xs text-white/65">Which businesses?</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">{NICHES.map(([label, q]) => <label key={q} className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-blue-600" checked={niches.includes(q)} onChange={(e) => setNiches((n) => (e.target.checked ? [...n, q] : n.filter((x) => x !== q)))} />{label}</label>)}</div>
        <input className="field mt-3" dir="auto" value={other} onChange={(e) => setOther(e.target.value)} placeholder="Others, separated by commas" aria-label="Other businesses" />
      </fieldset>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_100px]">
        <Field label="Country"><select className="field" value={country} onChange={(e) => setCountry(e.target.value)}>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="City or state"><input className="field" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Houston" /></Field>
        <Field label="Check up to"><input className="field" type="number" min={1} max={200} value={max} onChange={(e) => setMax(Number(e.target.value))} /></Field>
      </div>
      <label className="flex cursor-pointer items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-blue-600" checked={write} onChange={(e) => setWrite(e.target.checked)} /><span>Study each lead and write it a custom message<br /><span className="text-xs text-white/60">Also builds its demo. Everything waits in Outreach for your approval.</span></span></label>
      <ActionButton className="btn-primary w-full" run={() => runResearchAction(mode, all.join(','), location, max, write)} onDone={(r) => r.ok && onStarted?.()}>Scrape leads: up to {max * Math.max(all.length, 1)} businesses</ActionButton>
    </div>
  );
}

export function ScrapeLeads({ ready }: { ready: boolean }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <button className="btn-primary btn-sm" onClick={() => setOpen(true)}>Scrape leads</button>
      {open && <Modal title="Scrape leads" onClose={() => setOpen(false)}><ScrapeForm ready={ready} onStarted={() => { setOpen(false); router.push('/agents'); }} /></Modal>}
    </>
  );
}
