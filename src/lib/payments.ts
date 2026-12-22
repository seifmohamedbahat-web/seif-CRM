/** Where money comes from. */
export const MONEY_FROM = { shopify_affiliate: 'Shopify affiliate', shopify_partner: 'Shopify Partner', website: 'Websites', consultation: 'Consultations', other: 'Other' } as const;
export type MoneyFrom = keyof typeof MONEY_FROM;
export const isMoneyFrom = (s: unknown): s is MoneyFrom => typeof s === 'string' && Object.hasOwn(MONEY_FROM, s);

/** Ways a client can pay you. Plain details you choose to show on a payment page; no logins, no API access to your money. */
export type PayMethod = { id: string; type: PayType; label: string; value: string; note: string; enabled: boolean };
export type PayType = 'instapay' | 'vodafone_cash' | 'telda' | 'crypto' | 'bank' | 'other';
export const PAY_TYPES: Record<PayType, { name: string; field: string; hint: string }> = {
  instapay: { name: 'InstaPay', field: 'InstaPay address or link', hint: 'yourname@instapay, or your ipn.eg link' },
  vodafone_cash: { name: 'Vodafone Cash', field: 'Wallet number', hint: '010…' },
  telda: { name: 'Telda', field: 'Telda username or number', hint: '@username' },
  crypto: { name: 'Crypto wallet', field: 'Public wallet address', hint: 'Receiving address only. Never paste a seed phrase or private key.' },
  bank: { name: 'Bank transfer', field: 'IBAN or account number', hint: '' },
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
