import { Suspense } from 'react';
import Link from 'next/link';
import { pageAccess } from '@/lib/auth';
import { has, vercelReady } from '@/lib/env';
import { Card, CardHead, Empty, PageHeader } from '@/components/ui';
import * as github from '@/lib/integrations/github';
import * as vercel from '@/lib/integrations/vercel';
import * as supabase from '@/lib/integrations/supabase';
import * as namecheap from '@/lib/integrations/namecheap';
import { googleStatus, listDrive } from '@/lib/integrations/google';
import { linkedinStatus } from '@/lib/integrations/linkedin';
import { transactions } from '@/lib/integrations/shopify';
import * as impact from '@/lib/integrations/impact';
import { errMsg, money, timeAgo } from '@/lib/util';

export const metadata = { title: 'My accounts' };
export const dynamic = 'force-dynamic';

type Row = { name: string; url?: string; info: string };
const ACCOUNTS: { title: string; connected: () => boolean | Promise<boolean>; load: () => Promise<Row[]> }[] = [
  { title: 'GitHub repositories', connected: () => has('GITHUB_TOKEN_HQ'), load: async () => (await github.listRepos('hq')).map((r) => ({ name: r.full_name, url: r.html_url, info: `${r.private ? 'Private' : 'Public'}, pushed ${timeAgo(r.pushed_at)}` })) },
  { title: 'Vercel projects', connected: () => vercelReady(), load: async () => (await vercel.listProjects()).map((p) => ({ name: p.name, url: `https://${p.targets?.production?.alias?.[0] ?? `${p.name}.vercel.app`}`, info: p.targets?.production ? `Live, ${p.targets.production.readyState?.toLowerCase()}` : 'No live version' })) },
  { title: 'Supabase projects', connected: () => has('SUPABASE_ACCESS_TOKEN'), load: async () => (await supabase.listProjects()).map((p) => ({ name: p.name, url: `https://supabase.com/dashboard/project/${p.id}`, info: p.status.toLowerCase().replace(/_/g, ' ') })) },
  { title: 'Domains (Namecheap)', connected: () => namecheap.namecheapConfigured(), load: async () => (await namecheap.listDomains()).map((d) => ({ name: d.name, url: `https://${d.name}`, info: d.note ?? `${d.onHold ? 'Switched off by the registrar, open Namecheap. ' : ''}${d.expired ? 'Expired' : 'Renews'} ${d.expires}${d.autoRenew === false ? ', auto-renew is off' : ''}` })) },
  { title: 'Shopify Partner earnings', connected: () => has('SHOPIFY_PARTNER_ID', 'SHOPIFY_PARTNER_TOKEN'), load: async () => (await transactions()).map((t) => ({ name: `${t.shop ?? 'Shopify'}, ${t.kind}`, url: t.domain ? `https://${t.domain}` : undefined, info: `${t.money ? money(t.money.amount, t.money.currencyCode) : ''} ${timeAgo(t.at)}` })) },
  { title: 'impact.com commissions, last 90 days', connected: () => has('IMPACT_ACCOUNT_SID', 'IMPACT_AUTH_TOKEN'), load: async () => { const e = await impact.earnings(); return [...e.totals.map((t) => ({ name: `Total ${t.state}`, info: `${money(t.total, t.currency)}, ${t.count} ${t.count === 1 ? 'action' : 'actions'}` })), ...e.latest.map((a) => ({ name: `${a.program}, ${a.kind}, ${a.at.slice(0, 10)}`, info: `${money(a.amount, a.currency)}, ${a.state}` }))]; } },
  { title: 'impact.com programs', connected: () => has('IMPACT_ACCOUNT_SID', 'IMPACT_AUTH_TOKEN'), load: async () => (await impact.programs()).map((p) => ({ name: p.name, url: p.link ?? undefined, info: p.status })) },
  { title: 'LinkedIn', connected: async () => (await linkedinStatus()).connected, load: async () => { const l = await linkedinStatus(); return [{ name: l.name ?? 'LinkedIn', url: 'https://www.linkedin.com/in/me/', info: `Sign-in valid until ${l.expires?.slice(0, 10)}` }]; } },
  { title: 'Google Drive files made by the CRM', connected: async () => (await googleStatus()).connected, load: async () => (await listDrive()).slice(0, 15).map((f) => ({ name: f.name, url: f.webViewLink, info: `Changed ${timeAgo(f.modifiedTime)}` })) },
];

async function Account({ a }: { a: (typeof ACCOUNTS)[number] }) {
  if (!(await a.connected())) return <Empty title="Not connected" action={<Link href="/settings/connections" className="btn-ghost btn-sm">Connect</Link>} />;
  const r = await a.load().then((rows) => ({ rows, error: null }), (e) => ({ rows: [] as Row[], error: errMsg(e).slice(0, 200) }));
  if (r.error) return <Empty title="Could not load" sub={r.error} action={<Link href="/settings/connections" className="btn-ghost btn-sm">Check the connection</Link>} />;
  if (!r.rows.length) return <Empty title="Nothing here yet" />;
  return <ul className="divide-y divide-white/[0.06]">{r.rows.map((x) => <li key={x.name + x.url} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">{x.url ? <a href={x.url} target="_blank" rel="noreferrer" className="min-w-0 truncate hover:text-blue-300">{x.name}</a> : <span className="truncate">{x.name}</span>}<span className="shrink-0 text-xs text-white/60">{x.info}</span></li>)}</ul>;
}

export default async function Accounts() {
  await pageAccess('team', 'full');
  return (
    <>
      <PageHeader title="My accounts" sub="Live from the services you connected. Read only." actions={<Link href="/settings/connections" className="btn-ghost btn-sm">Manage connections</Link>} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {ACCOUNTS.map((a) => <Card key={a.title}><CardHead title={a.title} /><Suspense fallback={<div className="px-5 py-10 text-center text-xs text-white/60">Loading…</div>}><Account a={a} /></Suspense></Card>)}
      </div>
    </>
  );
}
