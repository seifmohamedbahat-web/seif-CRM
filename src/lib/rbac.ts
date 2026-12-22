// Who may do what. Enforced server-side in every page, server action, API route and agent tool, never only in the UI.
export type Role = 'owner' | 'partner' | 'sales' | 'finance' | 'leads' | 'content' | 'client_builder';
/** 'personal' is what belongs to the owner and not to the business: the mailbox, the Google files, the calendar, the phone and the laptop. */
export type Resource = 'leads' | 'messages' | 'content' | 'demos' | 'deals' | 'site' | 'money' | 'team' | 'agents' | 'analytics' | 'proposals' | 'personal';
export type Level = 'none' | 'view' | 'edit' | 'full';

const order: Level[] = ['none', 'view', 'edit', 'full'];
const ALL = { leads: 'full', messages: 'full', content: 'full', demos: 'full', deals: 'full', site: 'full', money: 'full', team: 'full', agents: 'full', analytics: 'full', proposals: 'full' } as const;

const M: Record<Role, Partial<Record<Resource, Level>>> = {
  owner: { ...ALL, personal: 'full' },
  partner: ALL,
  // Sales: the outreach part. Leads, messages, the demo that goes with them, follow-ups and meetings. No amounts.
  sales: { leads: 'edit', messages: 'edit', demos: 'edit', analytics: 'view' },
  // Finance: the money part. Payments, expenses, deals and consultations, and the clients they belong to.
  finance: { money: 'full', deals: 'full', analytics: 'view' },
  // Leads: add/edit leads & run research, view messages
  leads: { leads: 'edit', messages: 'view', agents: 'edit' },
  // Content: create, approve, publish content
  content: { content: 'full' },
  // Client builder: only assigned leads, create and edit demos, and how far their deals are
  client_builder: { leads: 'view', demos: 'edit', deals: 'edit', agents: 'view' },
};

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner', partner: 'Partner', sales: 'Sales', finance: 'Finance', leads: 'Leads', content: 'Content', client_builder: 'Client builder',
};
/** What a role opens, in the words of the person who gives it. */
export const ROLE_OPENS: Record<Role, string> = {
  owner: 'Everything, on this laptop without a login.',
  partner: 'Everything in the CRM: sales, money, content, agents, team and settings. Not your mailbox, your Google files or your laptop.',
  sales: 'Leads, clients, outreach, follow-ups, meetings and their numbers, with the Sales agent. No money.',
  finance: 'Finances, expenses, deals, consultations, clients and their numbers, with the Finance agent. No outreach.',
  leads: 'Finds, adds and studies leads, with the Leads agent. Reads the messages.',
  content: 'The content calendar: writes, approves and publishes posts, with the Content agent.',
  client_builder: 'Only the leads you give them, with their demos and deals. No prices.',
};
/** The agent of each role. It has the tools of that role only. */
export const AGENT: Record<Role, string> = {
  owner: 'Ask Seifo', partner: 'Ask Seifo', sales: 'Sales agent', finance: 'Finance agent', leads: 'Leads agent', content: 'Content agent', client_builder: 'Ask Seifo',
};
export const ROLES = Object.keys(ROLE_LABEL) as Role[];

export const levelOf = (role: Role, r: Resource): Level => M[role]?.[r] ?? 'none';
export const can = (role: Role, r: Resource, need: Level = 'view') => order.indexOf(levelOf(role, r)) >= order.indexOf(need);

/** There is one owner, so that role is never given. Only the owner takes a partner. */
export const rolesToGive = (me: Role): Role[] => (can(me, 'team', 'full') ? ROLES.filter((r) => r !== 'owner' && (r !== 'partner' || me === 'owner')) : []);
