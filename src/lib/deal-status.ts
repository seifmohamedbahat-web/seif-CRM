/** Words and colours of a deal. Kept apart from deals.ts, because the browser needs them too. */
export const DEAL_STATUS = { offer: 'Offer sent', in_progress: 'In progress', review: 'In review', delivered: 'Delivered', handed_over: 'Handed over', lost: 'Lost' } as const;
export type DealStatus = keyof typeof DEAL_STATUS;
export const DEAL_TONE = { offer: 'amber', in_progress: 'blue', review: 'amber', delivered: 'green', handed_over: 'green', lost: 'red' } as const;
export const CURRENCIES = ['EGP', 'USD', 'EUR', 'GBP', 'SAR', 'AED', 'USDT'];
/** What else belongs to a deal, for each kind of website: label and an example. */
export const DETAILS: Record<string, { label: string; eg: string; kind?: 'shopify' | 'custom' }> = {
  store: { label: 'Store address', eg: 'my-store.myshopify.com', kind: 'shopify' }, theme: { label: 'Theme', eg: 'Horizon', kind: 'shopify' }, plan: { label: 'Shopify plan', eg: 'Basic', kind: 'shopify' }, apps: { label: 'Apps', eg: 'Judge.me, Klaviyo', kind: 'shopify' }, products: { label: 'Products', eg: '120', kind: 'shopify' },
  tech: { label: 'Built with', eg: 'Next.js, Supabase', kind: 'custom' }, hosting: { label: 'Hosting', eg: 'Vercel', kind: 'custom' }, admin: { label: 'Admin page', eg: 'client.com/admin', kind: 'custom' },
  domain: { label: 'Domain', eg: 'client.com' }, pages: { label: 'Pages', eg: '7' }, languages: { label: 'Languages', eg: 'Arabic, English' }, design: { label: 'Design link', eg: 'figma.com/…' }, support: { label: 'Free changes until', eg: '1 March 2027' },
};
