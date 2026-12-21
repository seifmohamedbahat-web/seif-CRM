// Role-based access, mirroring section 1.6 of the plan.
// Enforced server-side in every server action, API route and agent tool (never only in the UI).
export type Role = 'owner' | 'sales' | 'leads' | 'content' | 'client_builder';
export type Resource = 'leads' | 'messages' | 'content' | 'demos' | 'site' | 'money' | 'team' | 'agents' | 'analytics' | 'proposals';
export type Level = 'none' | 'view' | 'edit' | 'full';

const order: Level[] = ['none', 'view', 'edit', 'full'];

const M: Record<Role, Partial<Record<Resource, Level>>> = {
  owner: { leads: 'full', messages: 'full', content: 'full', demos: 'full', site: 'full', money: 'full', team: 'full', agents: 'full', analytics: 'full', proposals: 'full' },
  // Sales: view & edit leads, approve/send/book messages, view demos, log deposits
  sales: { leads: 'edit', messages: 'edit', demos: 'view', money: 'edit', analytics: 'view' },
  // Leads: add/edit leads & run research, view messages
  leads: { leads: 'edit', messages: 'view', agents: 'edit' },
  // Content: create, approve, publish content
  content: { content: 'full' },
  // Client builder: only assigned leads, create/edit demos + client projects through the Builder agent; site is BLOCKED
  client_builder: { leads: 'view', demos: 'edit', agents: 'view' },
};

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner', sales: 'Sales', leads: 'Leads', content: 'Content', client_builder: 'Client builder',
};
export const ROLES = Object.keys(ROLE_LABEL) as Role[];

export const levelOf = (role: Role, r: Resource): Level => M[role]?.[r] ?? 'none';
export const can = (role: Role, r: Resource, need: Level = 'view') => order.indexOf(levelOf(role, r)) >= order.indexOf(need);

/** Client builders only see leads assigned to them. */
export const scopedToAssigned = (role: Role) => role === 'client_builder';
