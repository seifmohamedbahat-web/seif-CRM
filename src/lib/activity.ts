import { sql } from './db';

export type Actor = { type: 'user' | 'agent' | 'system'; name: string };

export async function logActivity(actor: Actor, action: string, entity?: string, entityId?: string, meta?: unknown) {
  try {
    await sql`insert into activity_log (actor_type, actor, action, entity, entity_id, meta)
      values (${actor.type}, ${actor.name}, ${action}, ${entity ?? null}, ${entityId ?? null}, ${meta ? sql.json(meta as never) : null})`;
  } catch (e) {
    console.error('activity log failed', e);
  }
}

export const userActor = (u: { name: string; email: string }): Actor => ({ type: 'user', name: u.name || u.email });
export const agentActor = (name: string): Actor => ({ type: 'agent', name });
export const SYSTEM: Actor = { type: 'system', name: 'system' };
