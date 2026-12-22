import { MONEY_FROM, type MoneyFrom } from './payments';

/** Checked for colour-blind readers on the background of the CRM, in this order. A thing keeps its colour on every page. Text never wears one. */
export const SERIES = ['#2563eb', '#e76624', '#00a888', '#d28e05', '#e24d8b'];
const COLOR: Record<MoneyFrom, string> = { shopify_affiliate: SERIES[0], shopify_partner: SERIES[1], website_shopify: SERIES[2], website_custom: '#8b5cf6', consultation: SERIES[3], other: SERIES[4] };
export const MONEY_SERIES = (Object.keys(MONEY_FROM) as MoneyFrom[]).map((key) => ({ key, name: MONEY_FROM[key], color: COLOR[key] }));
