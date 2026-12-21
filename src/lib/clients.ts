import { sql } from './db';

/** A client is anyone marked as one, plus every lead that already paid or has work in progress. */
export const CLIENT_STATUSES = ['deposit_paid', 'in_progress', 'delivered', 'paid_full'];
export const isClient = () => sql`(c.is_client or c.status in ${sql(CLIENT_STATUSES)})`;
