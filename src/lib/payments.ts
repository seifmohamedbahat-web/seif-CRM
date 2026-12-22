/** Where money comes from. */
export const MONEY_FROM = { shopify_affiliate: 'Shopify affiliate', shopify_partner: 'Shopify Partner', website_shopify: 'Shopify websites', website_custom: 'Custom coded websites', consultation: 'Consultations', other: 'Other' } as const;
export type MoneyFrom = keyof typeof MONEY_FROM;
/** The websites you sell are of two kinds, and a deal says which one it is. */
export const SITE_KINDS = { shopify: 'Shopify website', custom: 'Custom coded website' } as const;
export type SiteKind = keyof typeof SITE_KINDS;
export const isSiteKind = (s: unknown): s is SiteKind => typeof s === 'string' && Object.hasOwn(SITE_KINDS, s);
export const isWebsite = (s: string | null | undefined): s is 'website_shopify' | 'website_custom' => s === 'website_shopify' || s === 'website_custom';
export const isMoneyFrom = (s: unknown): s is MoneyFrom => typeof s === 'string' && Object.hasOwn(MONEY_FROM, s);

/** Ways a client can pay you. Plain details you choose to show on a payment page; no logins, no API access to your money. */
export type PayMethod = { id: string; type: PayType; label: string; value: string; note: string; enabled: boolean; bank?: Bank };
/** A bank account. Only what a client needs to send money, never a card number or a password. */
export type Bank = { currency: string; holder?: string; bank?: string; iban?: string; swift?: string; account?: string; routing?: string; sort?: string; address?: string };
type BankField = Exclude<keyof Bank, 'currency'>;
export const BANK_FIELDS: Record<BankField, string> = { holder: 'Account holder', bank: 'Bank', sort: 'Sort code', routing: 'Routing number (ABA)', account: 'Account number', iban: 'IBAN', swift: 'SWIFT or BIC', address: 'Bank address' };
/** Which details each currency needs, and which ones only some banks have. */
export const CURRENCIES_OF_BANKS: Record<string, { name: string; needs: BankField[]; also: BankField[] }> = {
  EUR: { name: 'Euro account', needs: ['holder', 'iban'], also: ['swift', 'bank', 'address'] },
  USD: { name: 'US dollar account', needs: ['holder', 'account', 'routing'], also: ['swift', 'bank', 'address'] },
  GBP: { name: 'British pound account', needs: ['holder', 'sort', 'account'], also: ['iban', 'swift', 'bank', 'address'] },
  EGP: { name: 'Egyptian pound account', needs: ['holder', 'iban'], also: ['account', 'swift', 'bank'] },
};
const bare = (s?: string) => (s ?? '').replace(/[\s-]/g, '').toUpperCase();
/** The check digits that are part of every IBAN. */
const ibanOk = (s: string) => /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s) && [...(s.slice(4) + s.slice(0, 4))].reduce((n, c) => Number(`${n}${parseInt(c, 36)}`) % 97, 0) === 1;
const luhn = (s: string) => /^\d{15,19}$/.test(s) && [...s].reverse().reduce((n, c, i) => n + (i % 2 ? (Number(c) * 2 > 9 ? Number(c) * 2 - 9 : Number(c) * 2) : Number(c)), 0) % 10 === 0;
export function checkBank(b: Bank | undefined): string | null {
  const c = b && Object.hasOwn(CURRENCIES_OF_BANKS, b.currency) ? CURRENCIES_OF_BANKS[b.currency] : null;
  if (!b || !c) return 'Choose the currency of the account';
  const gone = c.needs.find((f) => !b[f]?.trim());
  if (gone) return gone === 'holder' ? 'Write the name on the account' : `${c.name}: write the ${gone === 'iban' ? 'IBAN' : BANK_FIELDS[gone].toLowerCase()}`;
  if ([b.account, b.iban].some((x) => luhn(bare(x)))) return 'This looks like a card number. Never save a card here, only the account number';
  if (Object.values(b).some((x) => String(x ?? '').length > 160)) return 'That is too long';
  if (b.iban?.trim() && !ibanOk(bare(b.iban))) return 'This IBAN is not complete, or a digit is wrong';
  const r = bare(b.routing);
  if (r && !(/^\d{9}$/.test(r) && [...r].reduce((n, x, i) => n + Number(x) * [3, 7, 1][i % 3], 0) % 10 === 0)) return 'A routing number has nine digits. This one is not complete, or a digit is wrong';
  if (bare(b.sort) && !/^\d{6}$/.test(bare(b.sort))) return 'A sort code has six digits, like 12-34-56';
  if (bare(b.swift) && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bare(b.swift))) return 'A SWIFT code has 8 or 11 letters and digits';
  return null;
}
/** What the client reads, line by line. */
export const bankLines = (b: Bank): [string, string][] => (['holder', 'bank', 'sort', 'routing', 'account', 'iban', 'swift', 'address'] as const).flatMap((f) => (b[f]?.trim() ? [[BANK_FIELDS[f], b[f].trim()] as [string, string]] : []));
export const payName = (m: Pick<PayMethod, 'type' | 'bank'>) => (m.type === 'bank' && m.bank ? `Bank account (${m.bank.currency})` : PAY_TYPES[m.type].name);
/** Works from every country. The others need an Egyptian phone or bank. */
export const isAbroad = (m: Pick<PayMethod, 'type' | 'bank'>) => m.type === 'crypto' || (m.type === 'bank' && !!m.bank && m.bank.currency !== 'EGP');
/** The best way for this amount first: the account in the same currency, then what works where that money is used. */
export const sortForClient = (l: PayMethod[], currency: string) => { const rank = (m: PayMethod) => (m.bank?.currency === currency && currency !== 'EGP' ? 0 : isAbroad(m) === (currency !== 'EGP') ? 1 : 2); return [...l].sort((a, b) => rank(a) - rank(b)); };
export type PayType = 'instapay' | 'vodafone_cash' | 'telda' | 'crypto' | 'bank' | 'other';
export const PAY_TYPES: Record<PayType, { name: string; field: string; hint: string }> = {
  instapay: { name: 'InstaPay', field: 'InstaPay address or link', hint: 'yourname@instapay, or your ipn.eg link' },
  vodafone_cash: { name: 'Vodafone Cash', field: 'Wallet number', hint: '010…' },
  telda: { name: 'Telda', field: 'Telda username or number', hint: '@username' },
  crypto: { name: 'Crypto wallet', field: 'Public wallet address', hint: 'Receiving address only. Never paste a seed phrase or private key.' },
  bank: { name: 'Bank account', field: 'IBAN or account number', hint: '' },
  other: { name: 'Other', field: 'Details', hint: '' },
};

/** The network a wallet address belongs to. An address that starts with 0x is the same one on BNB Smart Chain and on Ethereum. */
export const chainOf = (a: string) => (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a) ? 'tron' : /^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/.test(a) ? 'bitcoin' : /^0x[0-9a-f]{40}$/i.test(a) ? 'ethereum' : null);
const COINS = { ethereum: 'USDT or USDC on BNB Smart Chain (BEP20) or Ethereum (ERC20)', tron: 'USDT on TRON (TRC20)', bitcoin: 'Bitcoin (BTC)' };
/** What the Trust Wallet box saves. It takes public addresses only, one or more. */
export function walletMethods(text: string): Omit<PayMethod, 'id'>[] {
  const words = [...new Set(text.split(/[\s,;]+/).filter(Boolean))];
  if (!words.length) throw new Error('Paste your wallet address');
  if (words.every((w) => /^[a-z]{3,12}$/i.test(w)) && words.length > 5) throw new Error('This looks like a secret phrase. Never paste it anywhere, here or on any website. The CRM needs only the public address: in Trust Wallet press Receive, then Copy.');
  return words.map((value) => {
    const bad = checkPayValue('crypto', value), chain = chainOf(value);
    if (bad) throw new Error(bad);
    if (!chain) throw new Error('This is not an address the CRM can read. In Trust Wallet press Receive, choose USDT, USDC or Bitcoin, then Copy. It starts with 0x, T, bc1, 1 or 3.');
    return { type: 'crypto' as const, label: COINS[chain], value, note: '', enabled: true };
  });
}

/** Stops the one mistake that would cost real money: saving a seed phrase or a private key as a wallet address. */
export function checkPayValue(type: PayType, value: string): string | null {
  const v = value.trim();
  if (!v) return 'Enter the payment details';
  if (v.length > 200) return 'That is too long';
  if (type === 'crypto') {
    if (v.split(/\s+/).length > 1) return 'A wallet address has no spaces. Never paste a seed phrase here.';
    if (/^(0x)?[0-9a-f]{64}$/i.test(v) || /^[5KL][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(v)) return 'This looks like a private key. Paste the public receiving address only.';
  }
  return null;
}
