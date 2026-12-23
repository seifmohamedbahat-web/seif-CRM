// Which role opens which page. The menu and the guard of every page read it here, so they cannot differ.
import { AGENT, can, type Role } from './rbac';

type Rule = (r: Role) => boolean;
const all: Rule = () => true, admin: Rule = (r) => can(r, 'team', 'full'), money: Rule = (r) => can(r, 'money', 'full'), mail: Rule = (r) => can(r, 'messages'), leads: Rule = (r) => can(r, 'leads');
export const OPENS = {
  '/dashboard': all, '/leads': leads, '/leads/pipeline': (r) => leads(r) && r !== 'client_builder', '/clients': (r) => (leads(r) && r !== 'client_builder') || money(r),
  '/followups': (r) => can(r, 'leads', 'edit'), '/meetings': mail, '/consultations': money, '/outreach': mail,
  '/finances': (r) => can(r, 'money'), '/invoices': money, '/expenses': money, '/projects': (r) => can(r, 'deals'), '/content': (r) => can(r, 'content'), '/analytics': (r) => can(r, 'analytics'), '/reports': money,
  '/seifo': all, '/calls': (r) => can(r, 'personal'), '/agents': (r) => can(r, 'agents'),
  '/settings/connectors': admin, '/settings/ai': admin, '/settings/notifications': admin, '/settings/site': admin, '/settings/team': admin, '/settings/activity': admin,
} satisfies Record<string, Rule> as Record<string, Rule>;

export type NavItem = { href: string; label: string; badge?: number };
export type NavGroup = { title: string; items: NavItem[] };
const GROUPS: [string, [string, string][]][] = [
  ['Sales', [['/dashboard', 'Dashboard'], ['/leads', 'Leads'], ['/leads/pipeline', 'Pipeline'], ['/clients', 'Clients'], ['/followups', 'Follow-ups'], ['/meetings', 'Meetings'], ['/consultations', 'Consultations'], ['/outreach', 'Outreach']]],
  ['Business', [['/finances', 'Finances'], ['/invoices', 'Invoices'], ['/expenses', 'Expenses'], ['/projects', 'Deals'], ['/content', 'Content'], ['/analytics', 'Analytics'], ['/reports', 'Reports']]],
  ['Assistant', [['/seifo', ''], ['/calls', 'Calls'], ['/agents', 'Agent hub']]],
  ['Admin', [['/settings/connectors', 'Connectors'], ['/settings/ai', 'AI and voice'], ['/settings/notifications', 'Notifications'], ['/settings/site', 'Brand and site'], ['/settings/team', 'Team and roles'], ['/settings/activity', 'Activity log']]],
];
export const menuFor = (role: Role, badges: Record<string, number> = {}): NavGroup[] =>
  GROUPS.map(([title, items]) => ({ title: title === 'Sales' && role === 'finance' ? 'Clients' : title, items: items.filter(([href]) => OPENS[href](role)).map(([href, label]) => ({ href, label: label || AGENT[role], ...(badges[href] !== undefined && { badge: badges[href] }) })) })).filter((g) => g.items.length);
