/** Words and colours of a deal. Kept apart from deals.ts, because the browser needs them too. */
export const DEAL_STATUS = { offer: 'Offer sent', in_progress: 'In progress', review: 'In review', delivered: 'Delivered', handed_over: 'Handed over', lost: 'Lost' } as const;
export type DealStatus = keyof typeof DEAL_STATUS;
export const DEAL_TONE = { offer: 'amber', in_progress: 'blue', review: 'amber', delivered: 'green', handed_over: 'green', lost: 'red' } as const;
export const CURRENCIES = ['EGP', 'USD', 'EUR', 'GBP', 'SAR', 'AED', 'USDT'];
