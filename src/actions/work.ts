'use server';
// Clients, follow-ups, meetings, projects and finances.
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
import { checkPayValue, PAY_TYPES, type PayMethod, type PayType } from '@/lib/payments';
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
const CUR = ['EGP', 'USD', 'EUR', 'SAR', 'AED', 'USDT'];
const amountOf = (fd: FormData) => { const n = Number(fd.get('amount')); if (!(n > 0) || n > 1e9) throw new Error('Enter an amount'); return n; };
const currencyOf = (fd: FormData) => { const c = s(fd.get('currency')) ?? 'EGP'; if (!CUR.includes(c)) throw new Error('Unknown currency'); return c; };
const companyOf = (fd: FormData) => { const id = s(fd.get('company_id')); if (id && !UUID.test(id)) throw new Error('Unknown lead or client'); return id; };

/** Names for the "who is this for" pickers, plus what the add forms need to know. */
export async function addFormData() {
  const u = await requireUser();
  if (!can(u.role, 'leads') || u.role === 'client_builder') return { companies: [], google: false };
  const rows = await sql`select id, name from companies where status <> 'unsubscribed' order by updated_at desc limit 500`;
  return { companies: rows.map((r) => ({ id: r.id as string, name: r.name as string })), google: (await googleStatus()).connected };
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

// ───── Projects ─────
export async function addProjectAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('demos', 'full');
    const name = s(fd.get('name')), repo = s(fd.get('repo_url')), live = s(fd.get('live_url')), companyId = companyOf(fd);
    if (!name) throw new Error('Project name is required');
    for (const l of [repo, live]) if (l && !/^https?:\/\//i.test(l)) throw new Error('Links must start with https://');
    await sql`insert into client_projects (company_id, name, repo, repo_url, vercel_url, created_by) values (${companyId}, ${name}, ${repo?.replace(/^https?:\/\/github\.com\//i, '') ?? null}, ${repo}, ${live}, ${u.name})`;
    if (companyId) await markClient(companyId);
    await logActivity(userActor(u), `added project: ${name}`, 'company', companyId ?? undefined);
    refresh();
  }, 'Project added');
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
export async function addExpenseAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('money', 'full');
    const e = expenseOf(fd);
    await sql`insert into expenses ${sql({ ...e, logged_by: u.name })}`;
    await logActivity(userActor(u), `logged expense: ${e.title}`, 'expense');
    refresh();
  }, 'Expense added');
}
export async function updateExpenseAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('money', 'full');
    const id = s(fd.get('id')), e = expenseOf(fd);
    if (!id || !UUID.test(id)) throw new Error('Unknown expense');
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
      const bad = checkPayValue(m.type as PayType, m.value);
      if (bad) throw new Error(`${PAY_TYPES[m.type].name}: ${bad}`);
      return { id: UUID.test(m.id) ? m.id : crypto.randomUUID(), type: m.type, label: String(m.label ?? '').trim().slice(0, 60), value: m.value.trim(), note: String(m.note ?? '').trim().slice(0, 200), enabled: !!m.enabled };
    });
    await saveSetting('payments', { methods: clean });
    await logActivity(userActor(u), 'updated payment methods', 'settings');
    refresh();
  }, 'Payment methods saved');
}

export async function createPaymentRequestAction(fd: FormData) {
  return safe(async () => {
    const u = await requireAccess('money', 'full');
    const title = s(fd.get('title')), companyId = companyOf(fd), kind = s(fd.get('kind')) ?? 'deposit';
    if (!title) throw new Error('What is the payment for?');
    if (!(await getSettings()).payments.methods.some((m) => m.enabled)) throw new Error('Add at least one payment method in Finances first');
    const token = randomToken(18);
    const amount = amountOf(fd), currency = currencyOf(fd);
    await sql`insert into payment_requests (token, company_id, title, amount, currency, kind, created_by) values (${token}, ${companyId}, ${title}, ${amount}, ${currency}, ${kind}, ${u.name})`;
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
/** Money that arrived becomes a payment: for the payment link it fits, or as other income. */
export async function addArrivalAction(id: string, requestId: string | null) {
  return safe(async () => {
    const u = await requireAccess('money', 'full');
    if (!UUID.test(id) || (requestId && !UUID.test(requestId))) throw new Error('Not found');
    const company = await addArrival(id, u.name, { requestId });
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
    const [r] = await sql`update payment_requests set status = 'submitted', payer_method = ${PAY_TYPES[method.type].name}, payer_ref = ${ref}, submitted_at = now() where token = ${token} and status = 'open' returning company_id, title`;
    if (!r) throw new Error('This link is already closed');
    await logActivity(SYSTEM, `client says they paid: ${r.title}`, 'company', r.company_id ?? undefined);
    await notify({ kind: 'payment', title: `A client says they paid: ${r.title}`, body: `${PAY_TYPES[method.type].name}, reference: ${ref}\nCheck the money arrived, then confirm it in Finances.`, href: '/finances' });
    revalidatePath(`/pay/${token}`);
  }, 'Thank you');
}
