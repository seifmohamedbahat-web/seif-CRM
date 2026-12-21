import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, AtSign, Eye, Globe, MapPin, Phone, Star } from 'lucide-react';
import { sql } from '@/lib/db';
import { pageAccess } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { appUrl } from '@/lib/env';
import { Card, CardHead, Pill, StatusPill } from '@/components/ui';
import { DemoLink, LogReply, MiniForms, NotesForm, QuickActions, StatusSelect } from '@/components/lead-actions';
import { ActionButton } from '@/components/action';
import { approveMessageAction, approveSequenceAction, rejectMessageAction } from '@/actions/crm';
import { fmtDate, money } from '@/lib/util';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const [c] = await sql`select name from companies where id = ${(await params).id}`.catch(() => []);
  return { title: c?.name ?? 'Lead' };
}

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await pageAccess('leads', 'view');
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [c] = await sql`select * from companies where id = ${id}`;
  if (!c || (u.role === 'client_builder' && c.assigned_to !== u.id)) notFound();

  const [contacts, [demo], msgs, meets, pays, acts, users, projects] = await Promise.all([
    sql`select * from contacts where company_id = ${id} order by is_primary desc, created_at`,
    sql`select * from demos where company_id = ${id} order by created_at desc limit 1`,
    sql`select * from messages where company_id = ${id} order by coalesce(sent_at, scheduled_at, created_at) desc, step desc`,
    sql`select * from meetings where company_id = ${id} order by starts_at desc`,
    sql`select * from payments where company_id = ${id} order by paid_at desc`,
    sql`select actor_type, actor, action, created_at from activity_log where entity_id = ${id} order by created_at desc limit 20`,
    can(u.role, 'team', 'full') ? sql`select id, name, email from users where status = 'active' order by name` : [],
    sql`select id, name, repo_url, vercel_url from client_projects where company_id = ${id}`,
  ]);

  const canEdit = can(u.role, 'leads', 'edit');
  const canMsg = can(u.role, 'messages', 'edit');
  const demoUrl = demo ? `${appUrl()}/demo/${demo.slug}` : null;
  const drafts = msgs.filter((m) => m.direction === 'out' && m.status === 'draft').sort((a, b) => a.step - b.step);
  type T = { at: Date | string; kind: string; title: string; body?: string; tone: 'blue' | 'violet' | 'amber' | 'green' | 'gray' | 'red' };
  const tl: T[] = [
    ...msgs.filter((m) => m.status !== 'draft').map((m): T => ({ at: m.sent_at ?? m.created_at, kind: m.direction === 'in' ? 'reply' : m.channel, tone: m.direction === 'in' ? 'violet' : m.status === 'failed' ? 'red' : m.status === 'skipped' ? 'gray' : 'blue',
      title: m.direction === 'in' ? `Reply${m.reply_class ? ` · ${m.reply_class.replace('_', ' ')}` : ''}` : `${m.channel} step ${m.step + 1} · ${m.status}`, body: m.body })),
    ...meets.map((m): T => ({ at: m.starts_at ?? m.created_at, kind: 'meeting', tone: 'amber', title: `${m.title ?? 'Meeting'}${m.attended ? ' · attended' : m.confirmed ? ' · confirmed' : ''}`, body: m.link ?? undefined })),
    ...pays.map((p): T => ({ at: p.paid_at, kind: 'payment', tone: 'green', title: `${p.kind} · ${money(p.amount, p.currency)}`, body: p.note ?? undefined })),
    ...acts.map((a): T => ({ at: a.created_at, kind: a.actor_type, tone: 'gray', title: `${a.actor}: ${a.action}` })),
  ].sort((a, b) => +new Date(b.at) - +new Date(a.at));

  return (
    <>
      <Link href="/leads" className="mb-5 inline-flex items-center gap-1.5 text-xs font-medium text-white/45 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" />All leads</Link>
      <header className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="eyebrow">{[c.industry, c.city].filter(Boolean).join(' · ') || 'Lead'}</div>
          <h1 dir="auto" className="mt-2 text-3xl font-black leading-tight tracking-tight sm:text-4xl">{c.name}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-2"><StatusPill status={c.status} /><Pill tone="cyan">score {c.score}</Pill><Pill tone="gray">{c.source.replace('_', ' ')}</Pill>{c.unsubscribed && <Pill tone="red">unsubscribed</Pill>}</div>
        </div>
        <div className="flex flex-col items-start gap-3 lg:items-end">
          <StatusSelect id={id} status={c.status} disabled={!canEdit} />
          <QuickActions id={id} hasDemo={!!demo} canEdit={can(u.role, 'demos', 'edit')} canMsg={canMsg} />
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-1">
          <Card>
            <CardHead title="Details" />
            <dl className="space-y-3.5 p-5 text-sm">
              {contacts.map((ct) => (
                <div key={ct.id}><dt className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/35">{ct.name || 'Contact'}{ct.role ? ` · ${ct.role}` : ''}</dt><dd className="mt-0.5 break-all" dir="ltr">{ct.email ?? <span className="text-white/30">no email</span>}</dd></div>
              ))}
              {c.phone && <div className="flex items-center gap-2.5"><Phone className="h-4 w-4 text-blue-400" /><a href={`tel:${c.phone}`} dir="ltr" className="hover:text-blue-300">{c.phone}</a></div>}
              {c.instagram && <div className="flex items-center gap-2.5"><AtSign className="h-4 w-4 text-blue-400" /><a href={`https://instagram.com/${c.instagram}`} target="_blank" rel="noreferrer" className="hover:text-blue-300">@{c.instagram}</a>{c.followers ? <span className="text-xs text-white/35">{c.followers.toLocaleString()} followers</span> : null}</div>}
              {c.maps_url && <div className="flex items-center gap-2.5"><MapPin className="h-4 w-4 text-blue-400" /><a href={c.maps_url} target="_blank" rel="noreferrer" className="truncate hover:text-blue-300">{c.address ?? 'Google Maps'}</a></div>}
              {c.rating && <div className="flex items-center gap-2.5"><Star className="h-4 w-4 text-amber-400" /><span>{Number(c.rating).toFixed(1)} <span className="text-white/35">({c.reviews_count ?? 0} reviews)</span></span></div>}
              <div className="flex items-center gap-2.5"><Globe className="h-4 w-4 text-blue-400" /><span className="text-white/60">{c.has_website ? c.website : 'No website'}</span></div>
              <div className="text-xs text-white/35">Language: <span className="text-white/60">{c.language}</span> · Channel: <span className="text-white/60">{c.channel_pref}</span></div>
              {c.bio && <p dir="auto" className="rounded-lg bg-white/[0.03] p-3 text-xs leading-relaxed text-white/50">{c.bio}</p>}
            </dl>
          </Card>
          <Card><CardHead title="Notes & ownership" /><div className="p-5"><NotesForm id={id} notes={c.notes ?? ''} assignedTo={c.assigned_to} users={users as never} canAssign={can(u.role, 'team', 'full')} /></div></Card>
        </div>

        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHead num="01" title="Demo website" sub={demo ? 'Public link you send to the lead' : 'Build one — it makes the outreach convert'} right={demo && <Pill tone="cyan"><Eye className="mr-1 h-3 w-3" />{demo.views} views</Pill>} />
            <div className="p-5">
              {demoUrl ? (
                <div className="space-y-4">
                  <DemoLink url={demoUrl} previewUrl={`/demo/${demo.slug}?preview=1`} />
                  <div className="h-[320px] overflow-hidden rounded-xl border border-white/10 bg-white sm:h-[380px]">
                    <iframe src={`/demo/${demo.slug}?preview=1`} title="Demo preview" className="pointer-events-none h-[760px] w-[200%] origin-top-left scale-50" loading="lazy" />
                  </div>
                  {demo.views >= 3 && <p className="text-xs text-amber-300">🔥 Opened {demo.views}× — this lead is hot. Call or message them now.</p>}
                </div>
              ) : <p className="text-sm text-muted">No demo yet. Click <b className="text-white">Build demo</b> above.</p>}
            </div>
          </Card>

          {drafts.length > 0 && (
            <Card className="border-blue-500/25">
              <CardHead num="02" title="Drafts waiting for approval" right={canMsg && <ActionButton className="btn-primary btn-sm" run={approveSequenceAction.bind(null, id)}>Approve all</ActionButton>} />
              <ul className="divide-y divide-white/[0.06]">
                {drafts.map((m) => (
                  <li key={m.id} className="space-y-2 px-5 py-4">
                    <div className="flex items-center justify-between gap-2"><Pill tone="blue">{m.channel} · step {m.step + 1}</Pill>{canMsg && <div className="flex gap-2"><ActionButton run={approveMessageAction.bind(null, m.id)}>Approve</ActionButton><ActionButton className="btn-danger btn-sm" run={rejectMessageAction.bind(null, m.id)}>Reject</ActionButton></div>}</div>
                    {m.subject && <div dir="auto" className="text-sm font-semibold">{m.subject}</div>}
                    <p dir="auto" className="whitespace-pre-wrap text-sm leading-relaxed text-white/70">{m.body}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {projects.length > 0 && (
            <Card><CardHead title="Client project" /><ul className="divide-y divide-white/[0.06]">{projects.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5 text-sm"><span className="font-semibold">{p.name}</span>{p.repo_url && <a className="text-blue-300 hover:underline" href={p.repo_url}>GitHub</a>}{p.vercel_url && <a className="text-blue-300 hover:underline" href={p.vercel_url}>Vercel</a>}</li>)}</ul></Card>
          )}

          <Card>
            <CardHead num="03" title="Timeline" sub="Messages, replies, meetings, payments and agent actions" />
            <div className="space-y-4 p-5">
              <div className="flex flex-wrap gap-2">{canMsg && <LogReply id={id} />}</div>
              {(canMsg || can(u.role, 'money', 'edit')) && <MiniForms id={id} canMeet={canMsg} canMoney={can(u.role, 'money', 'edit')} />}
              {tl.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : (
                <ol className="relative space-y-5 border-l border-white/10 pl-6">
                  {tl.map((t, i) => (
                    <li key={i} className="relative">
                      <span className={`absolute -left-[29px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-[#0b0b0c] ${t.tone === 'blue' ? 'bg-blue-400' : t.tone === 'violet' ? 'bg-violet-400' : t.tone === 'amber' ? 'bg-amber-400' : t.tone === 'green' ? 'bg-emerald-400' : t.tone === 'red' ? 'bg-red-400' : 'bg-white/30'}`} />
                      <div className="flex flex-wrap items-baseline gap-x-3"><span className="text-sm font-semibold">{t.title}</span><span className="font-mono text-[11px] text-white/35">{fmtDate(t.at)}</span></div>
                      {t.body && <p dir="auto" className="mt-1 line-clamp-4 whitespace-pre-wrap text-xs leading-relaxed text-white/50">{t.body}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
