// Shopify Partner API (read only): earnings from referrals, services, themes and apps.
import { env } from '../env';
import { jfetch } from './http';

type Money = { amount: string; currencyCode: string };
type Shop = { name: string; myshopifyDomain: string };
type Node = { __typename: string; id: string; createdAt: string; amount?: Money; netAmount?: Money; shop?: Shop | null; referred?: Shop };

// `shop` can be null on sales but not on referrals, and GraphQL refuses to merge the two, hence the alias below.
const net = (t: string) => `... on ${t} { netAmount { amount currencyCode } shop { name myshopifyDomain } }`;
const own = (t: string) => `... on ${t} { amount { amount currencyCode } shop { name myshopifyDomain } }`;
const query = (first: number, after: string, since: string) => `{ transactions(first: ${first}${after && `, after: ${JSON.stringify(after)}`}${since && `, createdAtMin: ${JSON.stringify(since)}`}) { pageInfo { hasNextPage } edges { cursor node { __typename id createdAt
  ... on ReferralTransaction { amount { amount currencyCode } referred: shop { name myshopifyDomain } }
  ${['ReferralAdjustment', 'LegacyTransaction'].map(own).join('\n  ')}
  ... on TaxTransaction { amount { amount currencyCode } }
  ${['ServiceSale', 'ServiceSaleAdjustment', 'ThemeSale', 'ThemeSaleAdjustment', 'AppSubscriptionSale', 'AppOneTimeSale', 'AppUsageSale', 'AppSaleAdjustment', 'AppSaleCredit'].map(net).join('\n  ')} } } } }`;

/** The latest 25, or with `all` every page (up to 4,000), newest first. */
export async function transactions(o: { all?: boolean; since?: Date } = {}) {
  const nodes: Node[] = [];
  for (let after = '', i = 0; i < (o.all ? 40 : 1); i++) {
    const j = await jfetch<{ data?: { transactions: { pageInfo?: { hasNextPage: boolean }; edges: { cursor: string; node: Node }[] } }; errors?: { message: string }[] }>(
      `https://partners.shopify.com/${encodeURIComponent(env('SHOPIFY_PARTNER_ID'))}/api/2026-10/graphql.json`,
      { method: 'POST', headers: { 'content-type': 'application/json', 'X-Shopify-Access-Token': env('SHOPIFY_PARTNER_TOKEN') }, body: JSON.stringify({ query: query(o.all ? 100 : 25, after, o.since?.toISOString() ?? '') }) });
    if (j.errors?.length || !j.data) throw new Error(`Shopify: ${j.errors?.map((e) => e.message).join('; ') || 'no data'}`);
    const { edges, pageInfo } = j.data.transactions;
    nodes.push(...edges.map((e) => e.node));
    if (!pageInfo?.hasNextPage || !edges.length) break;
    after = edges.at(-1)!.cursor;
  }
  return nodes.map((n) => ({
    id: n.id, at: n.createdAt, kind: n.__typename.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/ (transaction|sale)$/, ''),
    shop: (n.shop ?? n.referred)?.name ?? null, domain: (n.shop ?? n.referred)?.myshopifyDomain ?? null, money: n.amount ?? n.netAmount ?? null,
  }));
}
