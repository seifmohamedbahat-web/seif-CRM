// Money that reached you. Two ways to see it without logging in to anything:
//  1. Crypto: public blockchains show every transfer to your receiving address.
//  2. Vodafone Cash, InstaPay, Telda and banks have no API for personal accounts, but they send a message when money arrives.
//     Your phone forwards that message to /api/webhooks/money.
// Nothing here can move money, and nothing counts as income until the owner adds it.
import { createHash } from 'node:crypto';
import { sql } from './db';
import { safeEqual, sign } from './crypto';
import { getSettings } from './settings';
import { jfetch } from './integrations/http';
import { markClient } from './clients';
import { notify } from './notify';
import { errMsg, money } from './util';

export const SOURCES: Record<string, string> = { vodafone_cash: 'Vodafone Cash', instapay: 'InstaPay', telda: 'Telda', bank: 'Bank message', tron: 'Crypto (TRON)', bitcoin: 'Bitcoin', ethereum: 'Crypto (Ethereum)', bnb: 'Crypto (BNB Smart Chain)' };
export type Arrival = { externalId: string; source: string; amount: number; currency: string; sender?: string | null; ref?: string | null; at?: Date };

// ───── Messages from your phone ─────
/** The address the phone sends to carries this. It is made from AUTH_SECRET, so there is nothing to save. */
export const moneySecret = () => sign('money-in');
export const moneySecretOk = (got: string) => safeEqual(got, moneySecret());

const plain = (t: string) => t
  .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/٫/g, '.').replace(/٬/g, ',')
  .replace(/[\u064B-\u0652\u0640\u200e\u200f\u202a-\u202e]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
const CODE = /رمز|كود|الرقم السري|\botp\b|verification|one.?time|passcode|do not share|لا تشارك/i;
const IN = /استلام|استلمت|استقبال|استقبلت|ايداع|اضافه|تمت? الاضافه|وصلك|وصل لك|received|credited|deposited|sent you/i;
const OUT = /خصم|سحب|تم ارسال|ارسلت|قمت ب|debited|deducted|withdraw|you sent|you paid|purchase/i;
const CUR = 'جنيها?|ج\\.? ?م\\.?|egp|l\\.?e\\.?|le|usd|\\$|دولار';
const AMOUNT = new RegExp(`(?:(${CUR})\\s*([\\d,]+(?:\\.\\d+)?))|(?:([\\d,]+(?:\\.\\d+)?)\\s*(${CUR}))`, 'gi');

/** Reads one "money arrived" message. Anything else (codes, money going out, adverts) gives null and is not kept. */
export function readMoneyMessage(text: string, from = ''): Arrival | null {
  const t = plain(text), who = plain(from);
  if (!t || CODE.test(t)) return null;
  const got = t.search(IN), gone = t.search(OUT);
  if (got < 0 || (gone >= 0 && gone < got)) return null;
  let hit: { amount: number; currency: string } | null = null;
  for (const m of t.matchAll(AMOUNT)) {
    if (/رصيد|balance/i.test(t.slice(Math.max(0, m.index - 28), m.index))) continue; // what is left in the account
    const amount = Number((m[2] ?? m[3]).replace(/,/g, ''));
    if (amount > 0 && amount < 1e9) { hit = { amount, currency: /usd|\$|دولار/i.test(m[1] ?? m[4]) ? 'USD' : 'EGP' }; break; }
  }
  if (!hit) return null;
  const all = `${who} ${t}`;
  const source = /instapay|انستا ?باي|\bipn\b|لحظي/i.test(all) ? 'instapay' : /telda|تيلدا/i.test(all) ? 'telda' : /vodafone|vf[- ]?cash|فودافون/i.test(all) ? 'vodafone_cash' : 'bank';
  const sender = t.match(/(?:من|from)[^\d]{0,25}(01[0125]\d{8})/i)?.[1] ?? t.match(/([\w.-]+@instapay)/i)?.[1] ?? t.match(/^([\p{L} .'-]{2,40}?) sent you/iu)?.[1]?.trim() ?? null;
  const ref = t.match(/(?:رقم العمليه|رقم المرجع|المرجع|transaction(?: id| number| no\.?)?|reference(?: number| no\.?)?|\bref\b)[^\d]{0,12}(\d{6,})/i)?.[1] ?? null;
  return { ...hit, source, sender, ref, externalId: ref ? `${source}:${ref}` : `${source}:${createHash('sha256').update(t).digest('hex').slice(0, 32)}` };
}

// ───── Public blockchains ─────
// Only the real coins. Scammers send worthless tokens that are also called "USDT", so the contract is checked, not the name.
const TRON: Record<string, string> = { TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t: 'USDT' };
/** One 0x address works on all of these. Both readers are free and need no key. */
const EVM = [
  { source: 'ethereum', name: 'Ethereum', api: 'https://api.ethplorer.io', coins: { '0xdac17f958d2ee523a2206206994597c13d831ec7': 'USDT', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 'USDC' } as Record<string, string> },
  { source: 'bnb', name: 'BNB Smart Chain', api: 'https://api.binplorer.com', coins: { '0x55d398326f99059ff775485246999027b3197955': 'USDT', '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d': 'USDC' } as Record<string, string> },
];
const MIN = 0.01; // smaller transfers are spam that tries to put a lookalike address in your history

export const chainOf = (a: string) => (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a) ? 'tron' : /^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/.test(a) ? 'bitcoin' : /^0x[0-9a-f]{40}$/i.test(a) ? 'ethereum' : null);

/** Where to look for money sent to this address: one reader for each network it works on. */
function readersOf(address: string): { name: string; read: () => Promise<Arrival[]> }[] {
  const chain = chainOf(address), a = encodeURIComponent(address);
  if (chain === 'tron') return [{ name: 'TRON', read: async () => {
    const j = await jfetch<{ data: { transaction_id: string; token_info?: { address?: string; decimals?: number }; block_timestamp: number; from: string; to: string; type: string; value: string }[] }>(`https://api.trongrid.io/v1/accounts/${a}/transactions/trc20?only_to=true&only_confirmed=true&limit=50`);
    return j.data.filter((t) => t.type === 'Transfer' && t.to === address && TRON[t.token_info?.address ?? '']).map((t) => ({ externalId: `tron:${t.transaction_id}`, source: chain, amount: Number(t.value) / 10 ** (t.token_info?.decimals ?? 6), currency: TRON[t.token_info!.address!], sender: t.from, ref: t.transaction_id, at: new Date(t.block_timestamp) })).filter((t) => t.amount >= MIN);
  } }];
  if (chain === 'bitcoin') return [{ name: 'Bitcoin', read: async () => {
    const j = await jfetch<{ txid: string; vin: { prevout?: { scriptpubkey_address?: string } | null }[]; vout: { scriptpubkey_address?: string; value: number }[]; status: { confirmed: boolean; block_time?: number } }[]>(`https://mempool.space/api/address/${a}/txs`);
    return j.filter((t) => t.status.confirmed && !t.vin.some((v) => v.prevout?.scriptpubkey_address === address)).map((t) => ({ externalId: `bitcoin:${t.txid}`, source: chain, amount: t.vout.filter((v) => v.scriptpubkey_address === address).reduce((n, v) => n + v.value, 0) / 1e8, currency: 'BTC', ref: t.txid, at: new Date((t.status.block_time ?? 0) * 1000) })).filter((t) => t.amount >= 0.00001);
  } }];
  if (chain === 'ethereum') return EVM.map(({ source, name, api, coins }) => ({ name, read: async () => {
    const j = await jfetch<{ operations?: { timestamp: number; transactionHash: string; tokenInfo: { address: string; decimals: string | number }; type: string; value: string; from: string; to: string }[] }>(`${api}/getAddressHistory/${a}?apiKey=freekey&type=transfer&limit=100`);
    const coin = (t: { tokenInfo: { address: string } }) => coins[t.tokenInfo.address.toLowerCase()];
    return (j.operations ?? []).filter((t) => t.to?.toLowerCase() === address.toLowerCase() && coin(t)).map((t) => ({ externalId: `${source}:${t.transactionHash}`, source, amount: Number(t.value) / 10 ** Number(t.tokenInfo.decimals), currency: coin(t), sender: t.from, ref: t.transactionHash, at: new Date(t.timestamp * 1000) })).filter((t) => t.amount >= MIN);
  } }));
  return [{ name: 'this network', read: async () => { throw new Error('it is not a TRON, Bitcoin, Ethereum or BNB Smart Chain address, so arrivals cannot be read. Clients can still pay to it'); } }];
}

let checkedAt = 0;
/** Looks at your crypto addresses. At most every five minutes unless asked by hand. */
export async function syncWallets(force = false): Promise<{ added: number; problems: string[] }> {
  if (!force && Date.now() - checkedAt < 5 * 60_000) return { added: 0, problems: [] };
  checkedAt = Date.now();
  const out = { added: 0, problems: [] as string[] };
  const addresses = new Set((await getSettings()).payments.methods.filter((m) => m.type === 'crypto').map((m) => m.value));
  for (const a of addresses) for (const { name, read } of readersOf(a)) {
    try { for (const t of await read()) if (await arrived(t)) out.added++; }
    catch (e) { out.problems.push(`${a.slice(0, 6)}…${a.slice(-4)} on ${name}: ${errMsg(e)}`); }
  }
  return out;
}

/** Saves one arrival. False when it is already known. Old transfers are saved quietly. */
export async function arrived(t: Arrival): Promise<boolean> {
  const at = t.at ?? new Date();
  const [r] = await sql`insert into money_in (external_id, source, amount, currency, sender, ref, arrived_at) values (${t.externalId}, ${t.source}, ${t.amount}, ${t.currency}, ${t.sender ?? null}, ${t.ref ?? null}, ${at}) on conflict (external_id) do nothing returning id`;
  if (!r) return false;
  if (Date.now() - at.getTime() < 864e5) await notify({ kind: 'payment', title: `Money arrived: ${money(t.amount, t.currency)}`, body: `${SOURCES[t.source]}${t.sender ? `, from ${t.sender}` : ''}\nOpen Finances to add it to your payments.`, href: '/finances' });
  return true;
}

// ───── Adding it to your payments ─────
/** Closes a payment link as paid and records the payment, once. */
export async function settleRequest(id: string, by: string, via?: string): Promise<{ company_id: string | null; payment_id: string }> {
  const [r] = await sql`with q as (update payment_requests set status = 'paid', paid_at = now(), payer_method = coalesce(payer_method, ${via ?? null}) where id = ${id} and status in ('open','submitted') returning *)
    insert into payments (company_id, kind, amount, currency, method, note, logged_by) select company_id, kind, amount, currency, payer_method, concat_ws(' · ', title, payer_ref), ${by} from q returning id, company_id, kind`;
  if (!r) throw new Error('This request is already closed');
  if (r.company_id) await markClient(r.company_id);
  if (r.company_id) await sql`update companies set updated_at = now(), status = case when ${r.kind} = 'balance' then 'paid_full' when ${r.kind} = 'deposit' and status in ('new','researched','demo_ready','contacted','followup_1','followup_2','replied','meeting_booked','meeting_confirmed') then 'deposit_paid' else status end where id = ${r.company_id}`;
  return { company_id: r.company_id, payment_id: r.id };
}

/** New arrivals, each with the open payment link it fits: same amount and currency, the one the client reported first. */
export const waiting = () => sql`select m.*, q.id request_id, q.title request_title, c.name request_client from money_in m
  left join lateral (select * from payment_requests r where r.status in ('open','submitted') and r.amount = m.amount and r.currency = m.currency order by (r.status = 'submitted') desc, r.created_at limit 1) q on true
  left join companies c on c.id = q.company_id where m.status = 'new' order by m.arrived_at desc limit 50`;

/** `requestId`: the payment link it pays. Without one it is recorded as other income, for `companyId` when given. */
export async function addArrival(id: string, by: string, to: { requestId?: string | null; companyId?: string | null } = {}) {
  const [m] = await sql`update money_in set status = 'added' where id = ${id} and status = 'new' returning *`;
  if (!m) throw new Error('This one is already handled');
  try {
    let payment: string, company = to.companyId ?? null;
    if (to.requestId) { const r = await settleRequest(to.requestId, by, SOURCES[m.source]); payment = r.payment_id; company = r.company_id; }
    else {
      const [p] = await sql`insert into payments (company_id, kind, amount, currency, method, note, logged_by, paid_at) values (${company}, 'other', ${m.amount}, ${m.currency}, ${SOURCES[m.source] ?? m.source}, ${[m.sender && `From ${m.sender}`, m.ref].filter(Boolean).join(' · ') || null}, ${by}, ${m.arrived_at}) returning id`;
      payment = p.id;
      if (company) await markClient(company);
    }
    await sql`update money_in set payment_id = ${payment} where id = ${id}`;
    return company;
  } catch (e) { await sql`update money_in set status = 'new' where id = ${id}`; throw e; }
}
