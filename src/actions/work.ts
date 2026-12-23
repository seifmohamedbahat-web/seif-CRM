'use server';
// Clients, follow-ups, meetings, projects and finances.
import { addBooking, putAway } from '@/lib/inbox';
import { revalidatePath } from 'next/cache';
import { sql } from '@/lib/db';
import { requireAccess, requireUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { logActivity, SYSTEM, userActor } from '@/lib/activity';
import { publicUrl } from '@/lib/local';
import { randomToken } from '@/lib/crypto';
import { getSettings, saveSetting } from '@/lib/settings';
import { googleStatus } from '@/lib/integrations/google';
import { cancelMeeting, createMeeting, syncCalendar } from '@/lib/meetings';
import { finishRecording, syncNotes, writeNotes } from '@/lib/meeting-notes';
import { checkPayValue, isMoneyFrom, PAY_TYPES, walletMethods, type MoneyFrom, type PayMethod, type PayType, isWebsite, type SiteKind, isSiteKind, BANK_FIELDS, checkBank, payName, type Bank } from '@/lib/payments';
import { addConsultation, guestToClient, payConsultation, setConsultation, syncCal } from '@/lib/consultations';
import { projectOf, remindSubscriptions, saveSubscription } from '@/lib/costs';
import { CURRENCIES, ownDemo, saveDeal, type DealStatus } from '@/lib/deals';
import { syncEarnings } from '@/lib/income';
import { rates as readRates } from '@/lib/fx';
import { upsertLead } from '@/lib/agents/leads';
import { isRealWebsite, TZ } from '@/lib/util';
import { cleanCategory } from '@/lib/profit';
import { safe } from './safe';
import { markClient } from '@/lib/clients';
import { notify } from '@/lib/notify';
import { addArrival, settleRequest, syncWallets } from '@/lib/money-in';

const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const refresh = () => revalidatePath('/', 'layout');
const UUID = /^[0-9a-f-]{36}$/i;
const CUR = CURRENCIES;
const idOf = (id: string) => { if (!UUID.test(String(id))) throw new Error('Not found'); return id; };
const sourceOf = (v: unknown): MoneyFrom => { const x = s(v) ?? 'website_custom'; if (!isMoneyFrom(x)) throw new Error('Choose where the money came from'); return x; };
/** A typed day as noon, so that it is the same day in every timezone. */
const dayOf = (v: unknown) => { const d = s(v); if (!d) return undefined; if (!/^20\d\d-\d\d-\d\d$/.test(d) || !Date.parse(d)) throw new Error('Choose a date'); return new Date(`${d}T12:00:00Z`); };
const amountOf = (fd: FormData) => { const n = Number(fd.get('amount')); if (!(n > 0) || n > 1e9) throw new Error('Enter an amount'); return n; };
const currencyOf = (fd: FormData) => { const c = s(fd.get('currency')) ?? 'EGP'; if (!CUR.includes(c)) throw new Error('Unknown currency'); return c; };
const companyOf = (fd: FormData) => { const id = s(fd.get('company_id')); if (id && !UUID.test(id)) throw new Error('Unknown lead or client'); return id; };

/** Names for the "who is this for" pickers, plus what the add forms need to know. */
export async function addFormData() {
  const u = await requireUser();
  if (!(can(u.role, 'leads') || can(u.role, 'money', 'edit')) || u.role === 'client_builder') return { companies: [], google: false };
  const rows = await sql`select id, name, (select kind from client_projects p where p.company_id = c.id order by (status in ('lost', 'handed_over')), created_at desc limit 1) site from companies c where status <> 'unsubscribed' order by updated_at desc limit 500`;
  return { companies: rows.map((r) => ({ id: r.id as string, name: r.name as string, site: r.site as SiteKind | null })), google: (await googleStatus()).connected };
}

// ───── Clients ─────
export async function addClientAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('leads', 'edit');
    const name = s(fd.get('name'));
    if (!name) throw new Error('Client name is required');
    const r = await upsertLead({ name, industry: s(fd.get('industry')), city: s(fd.get('city')), phone: s(fd.get('phone')), instagram: s(fd.get('instagram')), email: s(fd.get('email')), contactName: s(fd.get('contact')), website: s(fd.get('website')), source: 'manual' });
    await sql`update companies set notes = coalesce(notes, ${s(fd.get('notes'))}) where id = ${r.id}`;
    await markClient(r.id);
    await logActivity(userActor(u), 'added client', 'company', r.id);
    refresh();
    return r;
  }, 'Client added');
}
export async function setClientAction(id: string, on: boolean) {
  return safe(async () => {
    const u = await requireAccess('leads', 'edit');
    if (on) await markClient(id); else await sql`update companies set is_client = false, updated_at = now() where id = ${id}`;
    await logActivity(userActor(u), on ? 'marked as client' : 'moved back to leads', 'company', id);
    refresh();
  }, on ? 'Now a client' : 'Moved back to leads');
}

export async function updateCompanyAction(id: string, fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('leads', 'edit');
    const name = s(fd.get('name')), email = s(fd.get('email'))?.toLowerCase() ?? null, contact = s(fd.get('contact')), website = s(fd.get('website'));
    if (!name) throw new Error('Name is required');
    if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Email is not valid');
    await sql`update companies set name = ${name}, industry = ${s(fd.get('industry'))}, city = ${s(fd.get('city'))}, address = ${s(fd.get('address'))}, phone = ${s(fd.get('phone'))}, instagram = ${s(fd.get('instagram'))?.replace(/^@/, '') ?? null}, website = ${website}, has_website = ${isRealWebsite(website)}, updated_at = now() where id = ${id}`;
    const [ct] = await sql`select id from contacts where company_id = ${id} order by is_primary desc, created_at limit 1`;
    if (ct) await sql`update contacts set name = ${contact}, email = ${email} where id = ${ct.id}`;
    else if (contact || email) await sql`insert into contacts (company_id, name, email, is_primary) values (${id}, ${contact}, ${email}, true)`;
    await logActivity(userActor(u), 'edited details', 'company', id);
    refresh();
  }, 'Saved');
}

// ───── Follow-ups ─────
export async function addFollowupAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('leads', 'edit');
    const title = s(fd.get('title')), at = s(fd.get('due_at')), companyId = companyOf(fd), channel = s(fd.get('channel')) ?? 'call';
    if (!title) throw new Error('What do you need to do?');
    if (!at || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(at)) throw new Error('Pick when to follow up');
    await sql`insert into followups (company_id, title, channel, due_at, note, created_by) values (${companyId}, ${title}, ${channel}, ${at}::timestamp at time zone ${TZ}, ${s(fd.get('note'))}, ${u.name})`;
    await logActivity(userActor(u), `planned follow-up: ${title}`, 'company', companyId ?? undefined);
    refresh();
  }, 'Follow-up added');
}
export async function followupDoneAction(id: string, done: boolean) {
  return safe(async () => {
    const u = await requireAccess('leads', 'edit');
    const [f] = await sql`update followups set done_at = ${done ? sql`now()` : null} where id = ${id} returning title, company_id`;
    if (f && done) await logActivity(userActor(u), `followed up: ${f.title}`, 'company', f.company_id ?? undefined);
    refresh();
  }, done ? 'Done' : 'Reopened');
}
export async function snoozeFollowupAction(id: string, days: number) {
  return safe(async () => {
    await requireAccess('leads', 'edit');
    await sql`update followups set due_at = greatest(due_at, now()) + make_interval(days => ${Math.min(Math.max(Math.round(days), 1), 60)}) where id = ${id}`;
    refresh();
  }, 'Moved');
}

// ───── Meetings ─────
export async function newMeetingAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('messages', 'edit');
    const r = await createMeeting({
      companyId: companyOf(fd), title: s(fd.get('title')) ?? 'Meeting', at: s(fd.get('starts_at')) ?? '', minutes: Number(fd.get('minutes')) || 30,
      link: s(fd.get('link')), guest: s(fd.get('guest')), notes: s(fd.get('notes')), meet: fd.get('meet') === 'on', invite: fd.get('invite') === 'on',
    }, userActor(u));
    refresh();
    return r;
  }, 'Meeting added');
}
export async function cancelMeetingAction(id: string) {
  return safe(async () => { const u = await requireAccess('messages', 'edit'); await cancelMeeting(id, true, userActor(u)); refresh(); }, 'Meeting cancelled');
}
export async function syncCalendarAction() {
  return safe(async () => { await requireAccess('messages', 'edit'); const r = await syncCalendar(); refresh(); return r; }, 'Google Calendar synced');
}

// ───── Consultations ─────
export async function addConsultationAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('messages', 'edit');
    const price = s(fd.get('price'));
    await addConsultation({
      companyId: companyOf(fd), title: s(fd.get('type')) ?? 'Consultation', type: s(fd.get('type')), at: s(fd.get('starts_at')) ?? '', minutes: Number(fd.get('minutes')) || 30, link: s(fd.get('link')), notes: s(fd.get('notes')), meet: fd.get('meet') === 'on',
      guestName: s(fd.get('guest_name')), guestEmail: s(fd.get('guest_email')), guestPhone: s(fd.get('guest_phone')), price: price ? Number(price) : null, currency: currencyOf(fd),
    }, userActor(u));
    refresh();
  }, 'Consultation added');
}
export async function payConsultationAction(id: string, fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('money', 'edit');
    await payConsultation(idOf(id), { amount: amountOf(fd), currency: currencyOf(fd), method: s(fd.get('method')), by: u.name });
    await logActivity(userActor(u), `consultation paid: ${fd.get('amount')} ${fd.get('currency')}`, 'payment');
    refresh();
  }, 'Payment recorded');
}
export async function setConsultationAction(id: string, on: boolean) {
  return safe(async () => { await requireAccess('messages', 'edit'); await setConsultation(idOf(id), on); refresh(); }, on ? 'It is in Consultations now' : 'Moved out. You still find it in Meetings');
}
export async function guestToClientAction(id: string) {
  return safe(async () => { const u = await requireAccess('leads', 'edit'); const company = await guestToClient(idOf(id)); await logActivity(userActor(u), 'made a consultation guest a client', 'company', company); refresh(); }, 'Now a client');
}
export async function syncCalAction() {
  return safe(async () => { await requireAccess('messages', 'edit'); const { bookings } = await syncCal(true); refresh(); return `${bookings} bookings read from Cal.com`; }, 'Cal.com read');
}

// ───── Notes of meetings ─────
export async function startRecordingAction(id: string | null) {
  return safe(async () => {
    const u = await requireAccess('messages', 'edit');
    const [m] = id ? await sql`select id, title from meetings where id = ${idOf(id)}` : await sql`insert into meetings (title, starts_at, source) values ('Meeting', now(), 'manual') returning id, title`;
    if (!m) throw new Error('Meeting not found');
    const [{ next }] = await sql`select coalesce(max(part) + 1, 0)::int as next from meeting_parts where meeting_id = ${m.id}`; // goes on after a recording that was cut off
    await logActivity(userActor(u), `started recording: ${m.title ?? 'a meeting'}`);
    return { id: m.id as string, title: (m.title as string) ?? 'Meeting', next: next as number };
  });
}
export async function finishRecordingAction(id: string) {
  return safe(async () => { const u = await requireAccess('messages', 'edit'); await finishRecording(idOf(id), userActor(u)); refresh(); }, 'Notes written');
}
export async function writeNotesAction(id: string) {
  return safe(async () => { await requireAccess('messages', 'edit'); await writeNotes(idOf(id)); refresh(); }, 'Notes written');
}
export async function transcriptAction(id: string) {
  return safe(async () => { await requireAccess('messages', 'view'); const [m] = await sql`select transcript from meetings where id = ${idOf(id)}`; return (m?.transcript as string) ?? ''; });
}
export async function syncNotesAction() {
  return safe(async () => { await requireAccess('messages', 'edit'); const { read } = await syncNotes(true); refresh(); return read; }, 'Fathom read');
}

// ───── Deals ─────
const priceOf = (v: unknown) => { const t = s(v); return t === null ? null : Number(t); };
export async function saveDealAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('deals', 'full'), id = s(fd.get('id'));
    if (id) idOf(id);
    const text = (k: string) => (fd.has(k) ? s(fd.get(k)) ?? '' : undefined);
    await saveDeal({
      id, companyId: companyOf(fd), name: fd.has('name') ? s(fd.get('name')) ?? '' : undefined, kind: s(fd.get('kind')) as SiteKind | null, scope: text('scope'), price: fd.has('price') ? priceOf(fd.get('price')) : undefined, currency: fd.has('currency') ? currencyOf(fd) : undefined, deposit: fd.has('deposit') ? priceOf(fd.get('deposit')) : undefined,
      due: text('due'), details: Object.fromEntries([...fd.keys()].filter((k) => k.startsWith('d_')).map((k) => [k.slice(2), String(fd.get(k) ?? '')])), status: (s(fd.get('status')) ?? undefined) as DealStatus | undefined, live: text('live_url'), repo: text('repo_url'), drive: text('drive_url'), notes: text('notes'), lostReason: text('lost_reason'),
    }, userActor(u));
    refresh();
  }, 'Deal saved');
}
export async function dealStatusAction(id: string, status: DealStatus, lostReason?: string) {
  return safe(async () => { const u = await requireAccess('deals', 'edit'); await saveDeal({ id: idOf(id), status, lostReason }, userActor(u)); refresh(); }, 'Saved');
}
/** A site you built somewhere else becomes the demo of this lead. */
export async function ownDemoAction(companyId: string, fd: FormData) {
  return safe(async () => { const u = await requireAccess('demos', 'edit'); await ownDemo(idOf(companyId), s(fd.get('url')) ?? '', userActor(u)); refresh(); }, 'Saved');
}

// ───── Finances ─────
function expenseOf(fd: FormData) {
  const title = s(fd.get('title')), date = s(fd.get('date'));
  if (!title) throw new Error('What was it for?');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Choose a date');
  // Noon UTC is the same calendar day in Cairo all year.
  const at = date ? new Date(`${date}T12:00:00Z`) : new Date();
  if (Number.isNaN(at.getTime())) throw new Error('Choose a date');
  return { title: title.slice(0, 200), category: cleanCategory(s(fd.get('category'))), amount: amountOf(fd), currency: currencyOf(fd), spent_at: at, note: s(fd.get('note')), direct: fd.get('direct') === '1' };
}
/** Only a project cost belongs to a project. */
async function projectFrom(fd: FormData) {
  const project = s(fd.get('project')), price = s(fd.get('project_price')), kind = s(fd.get('project_kind'));
  if (fd.get('direct') !== '1' || !project) return null;
  return projectOf({ project: project === 'new' ? 'new' : idOf(project), name: s(fd.get('project_name')), price: price ? Number(price) : null, currency: s(fd.get('project_currency')), kind: isSiteKind(kind) ? kind : null });
}
export async function saveSubscriptionAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('money', 'full'), id = s(fd.get('id'));
    await saveSubscription({ id: id && idOf(id), title: s(fd.get('title')) ?? '', amount: amountOf(fd), currency: currencyOf(fd), every: (s(fd.get('every')) ?? 'month') as 'month' | 'year', next: s(fd.get('next')) ?? '', note: s(fd.get('note')) });
    await remindSubscriptions();
    await logActivity(userActor(u), `saved subscription: ${s(fd.get('title'))}`, 'expense');
    refresh();
  }, 'Saved. You hear about it 7 days before it renews');
}
export async function stopSubscriptionAction(id: string, on: boolean) {
  return safe(async () => { const u = await requireAccess('money', 'full'); const [r] = await sql`update subscriptions set active = ${on} where id = ${idOf(id)} returning title`; if (r) await logActivity(userActor(u), `${on ? 'started' : 'stopped'} subscription: ${r.title}`, 'expense'); refresh(); }, on ? 'On again' : 'Stopped');
}
export async function addExpenseAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('money', 'full');
    const e = { ...expenseOf(fd), project_id: await projectFrom(fd) };
    await sql`insert into expenses ${sql({ ...e, logged_by: u.name })}`;
    await logActivity(userActor(u), `logged expense: ${e.title}`, 'expense');
    refresh();
  }, 'Expense added');
}
export async function updateExpenseAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('money', 'full');
    const id = s(fd.get('id'));
    if (!id || !UUID.test(id)) throw new Error('Unknown expense');
    const e = { ...expenseOf(fd), project_id: await projectFrom(fd) };
    const [r] = await sql`update expenses set ${sql(e)} where id = ${id} returning id`;
    if (!r) throw new Error('This expense was deleted');
    await logActivity(userActor(u), `edited expense: ${e.title}`, 'expense');
    refresh();
  }, 'Saved');
}
export async function deleteExpenseAction(id: string) {
  return safe(async () => {
    const u = await requireAccess('money', 'full');
    if (!UUID.test(String(id))) throw new Error('Unknown expense');
    const [r] = await sql`delete from expenses where id = ${id} returning title, amount, currency`;
    if (r) await logActivity(userActor(u), `deleted expense: ${r.title}, ${r.amount} ${r.currency}`, 'expense');
    refresh();
  }, 'Deleted');
}
export async function saveRatesAction(fd: FormData) {
  return safe(async () => {
    await requireAccess('money', 'full');
    const rates = { ...(await getSettings()).finance.rates };
    for (const c of CUR) { if (!fd.has(c)) continue; const n = Number(fd.get(c)); if (n > 0 && n < 1e6) rates[c] = n; else delete rates[c]; }
    await saveSetting('finance', { rates });
    refresh();
  }, 'Rates saved');
}

export async function savePayMethodsAction(list: PayMethod[]) {
  return safe(async () => {
    const u = await requireAccess('money', 'full');
    if (!Array.isArray(list) || list.length > 20) throw new Error('Too many payment methods');
    const clean = list.map((m) => {
      if (!(m.type in PAY_TYPES)) throw new Error('Unknown payment method');
      const b = m.type === 'bank' && m.bank ? Object.fromEntries(['currency', ...Object.keys(BANK_FIELDS)].flatMap((k) => { const v = String(m.bank![k as keyof Bank] ?? '').trim(); return v ? [[k, v]] : []; })) as Bank : undefined;
      if (b) { const bad = checkBank(b); if (bad) throw new Error(bad); }
      const value = b ? b.iban ?? b.account ?? '' : m.value, bad = checkPayValue(m.type as PayType, value);
      if (bad) throw new Error(`${PAY_TYPES[m.type].name}: ${bad}`);
      return { id: UUID.test(m.id) ? m.id : crypto.randomUUID(), type: m.type, label: String(m.label ?? '').trim().slice(0, 60), value: value.trim(), ...(b && { bank: b }), note: String(m.note ?? '').trim().slice(0, 200), enabled: !!m.enabled };
    });
    await saveSetting('payments', { methods: clean });
    await logActivity(userActor(u), 'updated payment methods', 'settings');
    refresh();
  }, 'Payment methods saved');
}

/** The Trust Wallet box. It keeps the other payment methods as they are. What was pasted is never written in a log. */
export async function saveWalletAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('money', 'full');
    const wallet = walletMethods(String(fd.get('address') ?? '')), { methods } = (await getSettings()).payments;
    const fresh = wallet.filter((w) => !methods.some((m) => m.type === 'crypto' && m.value.toLowerCase() === w.value.toLowerCase()));
    if (!fresh.length) throw new Error('This address is already saved');
    await saveSetting('payments', { methods: [...methods, ...fresh.map((w) => ({ ...w, id: crypto.randomUUID() }))].slice(0, 20) });
    await logActivity(userActor(u), 'added a wallet address', 'settings');
    refresh();
  }, 'Saved. The CRM now sees what arrives there');
}
export async function removeWalletAction(id: string) {
  return safe(async () => { const u = await requireAccess('money', 'full'), { methods } = (await getSettings()).payments; await saveSetting('payments', { methods: methods.filter((m) => m.id !== id || m.type !== 'crypto') }); await logActivity(userActor(u), 'removed a wallet address', 'settings'); refresh(); }, 'Removed');
}

/** Commissions from impact.com, Shopify Partner earnings and the exchange rates, right now. */
export async function refreshIncomeAction() {
  return safe(async () => {
    await requireAccess('money', 'full');
    const [r] = await Promise.all([syncEarnings(true), readRates(true)]);
    refresh();
    if (r.problems.length) throw new Error(r.problems.join(' · '));
    return `${r.saved} earnings read`;
  }, 'Up to date');
}
export async function updatePaymentAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('money', 'full');
    const id = idOf(s(fd.get('id')) ?? ''), kind = s(fd.get('kind')) ?? 'other', deal = s(fd.get('project_id'));
    if (!['deposit', 'balance', 'other'].includes(kind)) throw new Error('Unknown kind of payment');
    const from = sourceOf(fd.get('source')), [p] = deal && isWebsite(from) ? await sql`select kind from client_projects where id = ${idOf(deal)}` : [];
    const [r] = await sql`update payments set amount = ${amountOf(fd)}, currency = ${currencyOf(fd)}, source = ${p ? `website_${p.kind}` : from}, kind = ${kind}, method = ${s(fd.get('method'))}, note = ${s(fd.get('note'))}, project_id = ${deal ? idOf(deal) : null}, paid_at = case when to_char(paid_at at time zone ${TZ}, 'YYYY-MM-DD') = ${s(fd.get('date'))}::text then paid_at else coalesce(${dayOf(fd.get('date')) ?? null}, paid_at) end where id = ${id} returning id`;
    if (!r) throw new Error('This payment was deleted');
    await logActivity(userActor(u), 'edited a payment', 'payment');
    refresh();
  }, 'Saved');
}
export async function deletePaymentAction(id: string) {
  return safe(async () => {
    const u = await requireAccess('money', 'full');
    const [r] = await sql`delete from payments where id = ${idOf(id)} returning amount, currency, company_id`;
    if (r) await logActivity(userActor(u), `deleted payment: ${r.amount} ${r.currency}`, 'company', r.company_id ?? undefined);
    refresh();
  }, 'Deleted');
}

export async function createPaymentRequestAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('money', 'full');
    const title = s(fd.get('title')), companyId = companyOf(fd), kind = s(fd.get('kind')) ?? 'deposit';
    if (!title) throw new Error('What is the payment for?');
    if (!(await getSettings()).payments.methods.some((m) => m.enabled)) throw new Error('Add at least one payment method in Finances first');
    const token = randomToken(18);
    const amount = amountOf(fd), currency = currencyOf(fd);
    await sql`insert into payment_requests (token, company_id, title, amount, currency, kind, source, created_by) values (${token}, ${companyId}, ${title}, ${amount}, ${currency}, ${kind}, ${sourceOf(fd.get('source'))}, ${u.name})`;
    await logActivity(userActor(u), `created payment link: ${title}`, 'company', companyId ?? undefined);
    refresh();
    return { url: `${publicUrl()}/pay/${token}` };
  }, 'Payment link created. Copy it from Finances');
}

/** You press this after you see the money in your own app. It records the payment once. */
export async function confirmPaymentRequestAction(id: string) {
  return safe(async () => {
    const u = await requireAccess('money', 'full');
    const r = await settleRequest(id, u.name);
    await logActivity(userActor(u), 'confirmed a payment', 'company', r.company_id ?? undefined);
    refresh();
  }, 'Payment recorded');
}
/** Money that arrived becomes a payment: for the payment link it fits, or from the source you choose. */
export async function addArrivalAction(id: string, requestId: string | null, source?: string) {
  return safe(async () => {
    const u = await requireAccess('money', 'full');
    if (!UUID.test(id) || (requestId && !UUID.test(requestId))) throw new Error('Not found');
    const company = await addArrival(id, u.name, { requestId, source: requestId ? undefined : sourceOf(source) });
    await logActivity(userActor(u), 'added money that arrived', 'company', company ?? undefined);
    refresh();
  }, 'Added to your payments');
}
export async function ignoreArrivalAction(id: string) {
  return safe(async () => { await requireAccess('money', 'full'); await sql`update money_in set status = 'ignored' where id = ${id} and status = 'new'`; refresh(); }, 'Hidden');
}
export async function checkWalletsAction() {
  return safe(async () => {
    await requireAccess('money', 'full');
    const r = await syncWallets(true);
    refresh();
    if (r.problems.length) throw new Error(r.problems.join(' · '));
  }, 'Checked');
}

export async function cancelPaymentRequestAction(id: string) {
  return safe(async () => { await requireAccess('money', 'full'); await sql`update payment_requests set status = 'cancelled' where id = ${id} and status in ('open','submitted')`; refresh(); }, 'Link closed');
}

/** Public: called from /pay/<token> by the client. It only leaves a note for you to check; it never marks anything as paid. */
export async function submitPaymentAction(token: string, fd: FormData) {
  return safe(async () => {
    const methodId = s(fd.get('method')), ref = s(fd.get('ref'));
    if (!ref || ref.length > 120) throw new Error('Enter the transaction number or the name you paid from');
    const method = (await getSettings()).payments.methods.find((m) => m.enabled && m.id === methodId);
    if (!method) throw new Error('Choose how you paid');
    const [r] = await sql`update payment_requests set status = 'submitted', payer_method = ${payName(method)}, payer_ref = ${ref}, submitted_at = now() where token = ${token} and status = 'open' returning company_id, title`;
    if (!r) throw new Error('This link is already closed');
    await logActivity(SYSTEM, `client says they paid: ${r.title}`, 'company', r.company_id ?? undefined);
    await notify({ kind: 'payment', title: `A client says they paid: ${r.title}`, body: `${payName(method)}, reference: ${ref}\nCheck the money arrived, then confirm it in Finances.`, href: '/finances' });
    revalidatePath(`/pay/${token}`);
  }, 'Thank you');
}

// ───── Bookings from the owner's email ─────
export async function addBookingAction(id: string) { return safe(async () => { await requireAccess('personal', 'full'); await addBooking(id); revalidatePath('/meetings'); return 'It is in your calendar'; }, 'It is in your calendar'); }
export async function putAwayAction(id: string) { return safe(async () => { await requireAccess('personal', 'full'); await putAway(id); revalidatePath('/meetings'); }, 'Put away'); }
