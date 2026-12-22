import { sql } from './db';
import type { Range } from './range';
import { TZ } from './util';

/** Rows whose `column` is inside the period. Days are Cairo days, both ends included. */
export const within = (column: string, r: { from: string | null; to: string | null }) =>
  sql`${r.from ? sql`${sql(column)} >= ${r.from}::date::timestamp at time zone ${TZ}` : sql`true`} and ${r.to ? sql`${sql(column)} < (${r.to}::date + 1)::timestamp at time zone ${TZ}` : sql`true`}`;
/** The day, week or month a moment belongs to, as in `buckets()`. */
export const bucketOf = (column: string, step: Range['step']) => sql`to_char(date_trunc(${sql.unsafe(`'${step}'`)}, ${sql(column)} at time zone ${sql.unsafe(`'${TZ}'`)}), 'YYYY-MM-DD')`;
