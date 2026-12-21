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
