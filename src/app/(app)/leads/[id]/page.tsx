import Link from 'next/link';
import { notFound } from 'next/navigation';
import { look as sql } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { publicUrl } from '@/lib/local';
import { Card, CardHead, Tag, StatusTag } from '@/components/ui';
import { DemoLink, EditDetails, LogReply, NotesForm, QuickActions, StatusSelect } from '@/components/lead-actions';
import { ActionButton } from '@/components/action';
import { QuickAdd, type AddKind } from '@/components/quick-add';
import { ClientToggle, FollowupButtons } from '@/components/work-ui';
import { CLIENT_STATUSES } from '@/lib/clients';
import { approveMessageAction, approveSequenceAction, rejectMessageAction } from '@/actions/crm';
import { fmtDate, money } from '@/lib/util';
import { dealsFor } from '@/lib/deals';
import { NOTES_COLUMNS } from '@/lib/meeting-notes';
import { MeetingNotes, type WithNotes } from '@/components/meeting-notes';
import { DealView, OwnDemo } from '@/components/deal-ui';
import { findEmailsAction, studyLeadAction } from '@/actions/ai';
import type { Study } from '@/lib/agents/study';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const [c] = await sql`select name from companies where id = ${(await params).id}`.catch(() => []);
  return { title: c?.name ?? 'Lead' };
}

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [c] = await sql`select *, exists (select 1 from client_projects where company_id = ${id}) dealt from companies where id = ${id}`;
  const client = !!c && (c.is_client || CLIENT_STATUSES.includes(c.status));
  // Finance opens clients, not leads.
  if (!c || (u.role === 'client_builder' && c.assigned_to !== u.id) || (!can(u.role, 'leads') && !(can(u.role, 'money', 'full') && (client || c.dealt)))) notFound();
  const seeMail = can(u.role, 'messages'), seeLeads = can(u.role, 'leads'), seeDemo = seeLeads || can(u.role, 'demos'), seeDeals = can(u.role, 'deals'), seePaid = can(u.role, 'money', 'full');

  const [contacts, [demo], msgs, meets, pays, acts, users, deals, todo] = await Promise.all([
    sql`select * from contacts where company_id = ${id} order by is_primary desc, created_at`,
    sql`select * from demos where company_id = ${id} order by created_at desc limit 1`,
    !seeMail ? [] : sql`select * from messages where company_id = ${id} order by coalesce(sent_at, scheduled_at, created_at) desc, step desc`,
    !seeMail ? [] : sql`select m.*, ${NOTES_COLUMNS()} from meetings m where company_id = ${id} order by starts_at desc`,
    !seePaid ? [] : sql`select * from payments where company_id = ${id} order by paid_at desc`,
    !seeLeads ? [] : sql`select actor_type, actor, action, created_at from activity_log where entity_id = ${id} order by created_at desc limit 20`,
    can(u.role, 'team', 'full') ? sql`select id, name, email from users where status = 'active' order by name` : [],
    seeDeals ? dealsFor(id) : [],
    sql`select id, title, channel, due_at, note, due_at < now() overdue from followups where company_id = ${id} and done_at is null order by due_at`,
  ]);

  const study = c.study as Study | null;
  const canEdit = can(u.role, 'leads', 'edit');
  const canMsg = can(u.role, 'messages', 'edit');
  const add: AddKind[] = [...(canEdit ? ['followup' as const] : []), ...(canMsg ? ['meeting' as const] : []), ...(can(u.role, 'deals', 'full') ? ['deal' as const] : []), ...(can(u.role, 'money', 'edit') ? ['payment' as const] : []), ...(can(u.role, 'money', 'full') ? ['request' as const] : [])];
  const demoUrl = demo ? `${publicUrl()}/demo/${demo.slug}` : null;
  const drafts = msgs.filter((m) => m.direction === 'out' && m.status === 'draft').sort((a, b) => a.step - b.step);
  type T = { at: Date | string; kind: string; title: string; body?: string; tone: 'blue' | 'amber' | 'green' | 'gray' | 'red' };
  const tl: T[] = [
    ...msgs.filter((m) => m.status !== 'draft').map((m): T => ({ at: m.sent_at ?? m.created_at, kind: m.direction === 'in' ? 'reply' : m.channel, tone: m.direction === 'in' ? 'blue' : m.status === 'failed' ? 'red' : m.status === 'skipped' ? 'gray' : 'blue',
      title: m.direction === 'in' ? `Reply${m.reply_class ? ` · ${m.reply_class.replace('_', ' ')}` : ''}` : `${m.channel} step ${m.step + 1} · ${m.status}`, body: m.body })),
    ...meets.map((m): T => ({ at: m.starts_at ?? m.created_at, kind: 'meeting', tone: 'amber', title: `${m.title ?? 'Meeting'}${m.attended ? ' · attended' : m.confirmed ? ' · confirmed' : ''}`, body: m.ai_notes?.summary ?? m.link ?? undefined })),
    ...pays.map((p): T => ({ at: p.paid_at, kind: 'payment', tone: 'green', title: `${p.kind} · ${money(p.amount, p.currency)}`, body: p.note ?? undefined })),
    ...acts.map((a): T => ({ at: a.created_at, kind: a.actor_type, tone: 'gray', title: `${a.actor}: ${a.action}` })),
  ].sort((a, b) => +new Date(b.at) - +new Date(a.at));

  return (
    <>
      <Link href={client ? '/clients' : '/leads'} className="mb-4 inline-block text-sm text-white/60 hover:text-white">{client ? 'All clients' : 'All leads'}</Link>
      <header className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h1 dir="auto" className="text-2xl font-semibold tracking-tight">{c.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/60">{client && <Tag tone="green">Client</Tag>}<StatusTag status={c.status} /><span>{[c.industry, c.city].filter(Boolean).join(', ')}</span><span>Score {c.score}</span>{c.unsubscribed && <Tag tone="red">Unsubscribed</Tag>}</div>
        </div>
        <div className="flex flex-col items-start gap-3 lg:items-end">
          <div className="flex flex-wrap gap-2">{canEdit && !CLIENT_STATUSES.includes(c.status) && <ClientToggle id={id} on={c.is_client} />}{add.length > 0 && <QuickAdd kinds={add} companyId={id} />}</div>
          <StatusSelect key={c.status} id={id} status={c.status} disabled={!canEdit} />
          <QuickActions id={id} hasDemo={!!demo} canEdit={can(u.role, 'demos', 'edit')} canMsg={canMsg} />
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-1">
          <Card>
            <CardHead title="Details" right={canEdit && <EditDetails id={id} c={{ name: c.name, industry: c.industry, city: c.city, country: c.country, phone: c.phone, instagram: c.instagram, website: c.website, address: c.address, contact: contacts[0]?.name ?? null, email: contacts[0]?.email ?? null }} />} />
            <dl className="space-y-3.5 p-5 text-sm">
              {contacts.map((ct) => (
                <div key={ct.id}><dt className="text-xs text-white/60">{ct.name || 'Contact'}{ct.role ? ` · ${ct.role}` : ''}</dt><dd className="mt-0.5 break-all" dir="ltr">{ct.email ?? <span className="text-white/60">no email</span>}</dd></div>
              ))}
              {c.phone && <div className="flex items-center gap-2.5"><span className="w-20 text-white/60">Phone</span><a href={`tel:${c.phone}`} dir="ltr" className="hover:text-brand-400">{c.phone}</a></div>}
              {c.instagram && <div className="flex items-center gap-2.5"><span className="w-20 text-white/60">Instagram</span><a href={`https://instagram.com/${c.instagram}`} target="_blank" rel="noreferrer" className="hover:text-brand-400">@{c.instagram}</a>{c.followers ? <span className="text-xs text-white/60">{c.followers.toLocaleString()} followers</span> : null}</div>}
              {c.linkedin && /^https:/.test(c.linkedin) && <div className="flex items-center gap-2.5"><span className="w-20 text-white/60">LinkedIn</span><a href={c.linkedin} target="_blank" rel="noreferrer" className="hover:text-brand-400">Open page</a></div>}
              {c.facebook && /^https?:/.test(c.facebook) && <div className="flex items-center gap-2.5"><span className="w-20 text-white/60">Facebook</span><a href={c.facebook} target="_blank" rel="noreferrer" className="hover:text-brand-400">Open page</a></div>}
              {c.maps_url && <div className="flex items-center gap-2.5"><span className="w-20 shrink-0 text-white/60">Address</span><a href={c.maps_url} target="_blank" rel="noreferrer" className="truncate hover:text-brand-400">{c.address ?? 'Google Maps'}</a></div>}
              {c.rating && <div className="flex items-center gap-2.5"><span className="w-20 text-white/60">Rating</span><span>{Number(c.rating).toFixed(1)} <span className="text-white/60">({c.reviews_count ?? 0} reviews)</span></span></div>}
              <div className="flex items-center gap-2.5"><span className="w-20 shrink-0 text-white/60">Website</span>{c.has_website && c.website ? <a href={/^https?:/i.test(c.website) ? c.website : `https://${c.website}`} target="_blank" rel="noreferrer" dir="ltr" className="truncate hover:text-brand-400">{c.website}</a> : <span className="text-white/60">No website</span>}</div>
              {canEdit && c.has_website && <ActionButton run={findEmailsAction.bind(null, id)}>Find emails</ActionButton>}
              <div className="text-xs text-white/60">Language: <span className="text-white/60">{c.language}</span> · Channel: <span className="text-white/60">{c.channel_pref}</span></div>
              {c.bio && <p dir="auto" className="rounded-lg bg-tint p-3 text-xs leading-relaxed text-white/60">{c.bio}</p>}
            </dl>
          </Card>
          {seeLeads && <Card>
            <CardHead title="What the study found" right={canEdit && <ActionButton run={studyLeadAction.bind(null, id)}>{study ? 'Study again' : 'Study'}</ActionButton>} />
            {study ? (
              <div className="space-y-3 p-5 text-sm">
                <p dir="auto">{study.summary}</p>
                {study.good.length > 0 && <div><div className="text-xs text-white/60">Good</div><ul className="mt-1 list-disc space-y-0.5 pl-4 text-white/80">{study.good.map((x) => <li key={x} dir="auto">{x}</li>)}</ul></div>}
                {study.missing.length > 0 && <div><div className="text-xs text-white/60">Missing without a website</div><ul className="mt-1 list-disc space-y-0.5 pl-4 text-white/80">{study.missing.map((x) => <li key={x} dir="auto">{x}</li>)}</ul></div>}
                {study.hook && <div><div className="text-xs text-white/60">Opening line</div><p dir="auto" className="mt-1">{study.hook}</p></div>}
              </div>
            ) : <p className="p-5 text-sm text-muted">Not studied yet. It happens by itself before the messages are written.</p>}
          </Card>}
          {meets.some((m) => m.ai_notes || m.heard) && <Card><CardHead title="Notes from meetings" /><div className="divide-y divide-line">{meets.filter((m) => m.ai_notes || m.heard).map((m) => <div key={m.id} className="px-5 py-3.5"><div className="mb-1 flex justify-between gap-3 text-sm"><bdi>{m.title ?? 'Meeting'}</bdi><span className="shrink-0 text-xs text-white/60">{fmtDate(m.starts_at)}</span></div><MeetingNotes m={m as unknown as WithNotes} edit={canMsg} /></div>)}</div></Card>}
          <Card><CardHead title="Notes & ownership" /><div className="p-5"><NotesForm id={id} notes={c.notes ?? ''} assignedTo={c.assigned_to} users={users as never} canAssign={can(u.role, 'team', 'full')} /></div></Card>
        </div>

        <div className="space-y-4 lg:col-span-2">
          {(deals.length > 0 || can(u.role, 'deals', 'full')) && (
            <Card>
              <CardHead title={deals.length > 1 ? 'Deals' : 'Deal'} sub={deals.length ? undefined : 'What you agreed: price, deposit, delivery date and the finished site'} right={can(u.role, 'deals', 'full') && <QuickAdd kinds={['deal']} companyId={id} label={deals.length ? 'Another deal' : 'Add the deal'} className={deals.length ? 'btn-ghost btn-sm' : 'btn-primary btn-sm'} />} />
              {deals.length > 0 && <ul className="divide-y divide-line">{deals.map((d) => <li key={d.id} className="p-5"><DealView d={{ ...d, company: null }} full={seePaid} edit={can(u.role, 'deals', 'edit')} pay={can(u.role, 'money', 'edit') && d.status !== 'lost' && (d.left ?? 1) > 0 && <QuickAdd kinds={['payment']} companyId={id} label="Add payment" className="btn-primary btn-sm" />} /></li>)}</ul>}
            </Card>
          )}
          {seeDemo && <Card>
            <CardHead title="Demo website" sub={demo?.url ? 'Your own site. The short link counts who opens it' : demo ? 'Public link you send to the lead' : 'Build one, or use a site you already made'} right={demo && <Tag>{demo.views === 1 ? '1 view' : `${demo.views} views`}</Tag>} />
            <div className="p-5">
              {demoUrl ? (
                <div className="space-y-4">
                  <DemoLink url={demoUrl} previewUrl={demo.url ?? `/demo/${demo.slug}?preview=1`} />
                  {can(u.role, 'demos', 'edit') && <OwnDemo companyId={id} url={demo.url} />}
                  {!demo.url && <div className="h-[320px] overflow-hidden rounded-xl border border-line bg-white sm:h-[380px]">
                    <iframe src={`/demo/${demo.slug}?preview=1`} title="Demo preview" className="pointer-events-none h-[760px] w-[200%] origin-top-left scale-50" />
                  </div>}
                  {demo.views >= 3 && <p className="text-xs text-amber-300">Opened {demo.views} times. Call or message them now.</p>}
                </div>
              ) : <div className="space-y-3"><p className="text-sm text-muted">No demo yet. Press <b className="text-white">Build demo</b> above, or use a site you built yourself.</p>{can(u.role, 'demos', 'edit') && <OwnDemo companyId={id} url={null} />}</div>}
            </div>
          </Card>}

          {todo.length > 0 && (
            <Card>
              <CardHead title="Follow-ups" />
              <ul className="divide-y divide-line">{todo.map((f) => <li key={f.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><div><div dir="auto" className="text-sm">{f.title}</div><div className="mt-0.5 text-xs text-white/60"><Tag tone={f.overdue ? 'red' : 'gray'}>{fmtDate(f.due_at)}</Tag> · {f.channel}</div></div>{canEdit && <FollowupButtons id={f.id} />}</li>)}</ul>
            </Card>
          )}

          {drafts.length > 0 && (
            <Card className="border-blue-500/25">
              <CardHead title="Drafts waiting for approval" right={canMsg && <ActionButton className="btn-primary btn-sm" run={approveSequenceAction.bind(null, id)}>Approve all</ActionButton>} />
              <ul className="divide-y divide-line">
                {drafts.map((m) => (
                  <li key={m.id} className="space-y-2 px-5 py-4">
                    <div className="flex items-center justify-between gap-2"><Tag tone="blue">{m.channel} · step {m.step + 1}</Tag>{canMsg && <div className="flex gap-2"><ActionButton run={approveMessageAction.bind(null, m.id)}>Approve</ActionButton><ActionButton className="btn-danger btn-sm" run={rejectMessageAction.bind(null, m.id)}>Reject</ActionButton></div>}</div>
                    {m.subject && <div dir="auto" className="text-sm font-semibold">{m.subject}</div>}
                    <p dir="auto" className="whitespace-pre-wrap text-sm leading-relaxed text-white/70">{m.body}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <CardHead title="Timeline" sub={seeLeads ? 'Messages, replies, meetings, payments and agent actions' : 'Payments'} />
            <div className="space-y-4 p-5">
              <div className="flex flex-wrap gap-2">{canMsg && <LogReply id={id} />}</div>
              {tl.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : (
                <ol className="relative space-y-5 border-l border-line pl-6">
                  {tl.map((t, i) => (
                    <li key={i} className="relative">
                      <span className={`absolute -left-[29px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-surface ${t.tone === 'blue' ? 'bg-blue-400' : t.tone === 'amber' ? 'bg-amber-400' : t.tone === 'green' ? 'bg-emerald-400' : t.tone === 'red' ? 'bg-red-400' : 'bg-white/30'}`} />
                      <div className="flex flex-wrap items-baseline gap-x-3"><span className="text-sm font-semibold">{t.title}</span><span className="font-mono text-xs text-white/60">{fmtDate(t.at)}</span></div>
                      {t.body && <p dir="auto" className="mt-1 line-clamp-4 whitespace-pre-wrap text-xs leading-relaxed text-white/60">{t.body}</p>}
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
