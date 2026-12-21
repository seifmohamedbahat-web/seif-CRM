import { sql } from './db';
import { notify } from './notify';

/** A client is anyone marked as one, plus every lead that already paid or has work in progress. */
export const CLIENT_STATUSES = ['deposit_paid', 'in_progress', 'delivered', 'paid_full'];
export const isClient = () => sql`(c.is_client or c.status in ${sql(CLIENT_STATUSES)})`;

/** Marks a lead as a client, and tells the owner the first time it happens. */
export async function markClient(id: string) {
  const [c] = await sql`update companies set is_client = true, updated_at = now() where id = ${id} and not is_client returning name`;
  if (c) await notify({ kind: 'client', title: `New client: ${c.name}`, body: c.name, href: `/leads/${id}` });
}
