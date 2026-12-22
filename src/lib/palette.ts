import { MONEY_FROM, type MoneyFrom } from './payments';

/** Checked for colour-blind readers on the background of the CRM, in this order. A thing keeps its colour on every page. Text never wears one. */
export const SERIES = ['#2563eb', '#e76624', '#00a888', '#d28e05', '#e24d8b'];
export const MONEY_SERIES = (Object.keys(MONEY_FROM) as MoneyFrom[]).map((key, i) => ({ key, name: MONEY_FROM[key], color: SERIES[i] }));
