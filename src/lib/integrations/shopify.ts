// Shopify Partner API (read only): earnings from referrals, services, themes and apps.
import { env } from '../env';
import { jfetch } from './http';

type Money = { amount: string; currencyCode: string };
type Shop = { name: string; myshopifyDomain: string };
type Node = { __typename: string; id: string; createdAt: string; amount?: Money; netAmount?: Money; shop?: Shop | null; referred?: Shop };

// `shop` can be null on sales but not on referrals, and GraphQL refuses to merge the two, hence the alias below.
const net = (t: string) => `... on ${t} { netAmount { amount currencyCode } shop { name myshopifyDomain } }`;
const QUERY = `{ transactions(first: 25) { edges { node { __typename id createdAt
  ... on ReferralTransaction { amount { amount currencyCode } referred: shop { name myshopifyDomain } }
  ${['ServiceSale', 'ThemeSale', 'AppSubscriptionSale', 'AppOneTimeSale', 'AppUsageSale'].map(net).join('\n  ')} } } } }`;

export async function transactions() {
  const j = await jfetch<{ data?: { transactions: { edges: { node: Node }[] } }; errors?: { message: string }[] }>(
    `https://partners.shopify.com/${encodeURIComponent(env('SHOPIFY_PARTNER_ID'))}/api/2026-10/graphql.json`,
    { method: 'POST', headers: { 'content-type': 'application/json', 'X-Shopify-Access-Token': env('SHOPIFY_PARTNER_TOKEN') }, body: JSON.stringify({ query: QUERY }) });
  if (j.errors?.length || !j.data) throw new Error(`Shopify: ${j.errors?.map((e) => e.message).join('; ') || 'no data'}`);
  return j.data.transactions.edges.map(({ node: n }) => ({
    id: n.id, at: n.createdAt, kind: n.__typename.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/ (transaction|sale)$/, ''),
    shop: (n.shop ?? n.referred)?.name ?? null, domain: (n.shop ?? n.referred)?.myshopifyDomain ?? null, money: n.amount ?? n.netAmount ?? null,
  }));
}
