import { sql } from './db';
import type { PayMethod } from './payments';

export type LeadMode = 'email' | 'instagram' | 'linkedin';
export type AiChoices = { chat: string; writing: string; fast: string; codeOnKey: boolean };

export type Settings = {
  brand: {
    name: string; agent: string; tagline: string; email: string; phone: string; whatsapp: string;
    instagram: string; linktree: string; bookingUrl: string; website: string; city: string; services: string;
  };
  offer: { demoNote: string; priceNote: string; deposit: string; delivery: string; demoTime: string; questions: string };
  outreach: {
    autoApprove: boolean; dailyEmailCap: number; senderName: string; footerAddress: string;
    followupDays: [number, number]; igDailyDraftCap: number;
  };
  research: { dailyEnabled: boolean; presets: { mode: LeadMode; query: string; location: string; max: number }[] };
  site: { repo: string; branch: string; configPath: string };
  clients: { org: string; templateRepo: string };
  voice: { lang: 'ar-EG' | 'en-US'; /** Rings inside the CRM, free */ dailyCall: boolean; callAt: string; /** A real phone call through Bland, paid */ phoneCall: boolean; phone: string; elevenVoice: string };
  /** 'provider:model' per job. Empty = the default. */
  ai: AiChoices;
  computer: { enabled: boolean };
  /** GitHub and Vercel sign-ins of this computer that the CRM may use. */
  signins: { github: boolean; vercel: boolean };
  /** The bell always shows everything. These choose what else is sent, and where. */
  notify: { to: string; push: boolean; email: Record<'access' | 'lead' | 'client' | 'agent' | 'reply' | 'payment', boolean> };
  payments: { methods: PayMethod[] };
  /** How much one unit of a currency is worth in EGP, typed by the owner. */
  finance: { rates: Record<string, number> };
};

export const DEFAULTS: Settings = {
  brand: {
    name: 'Seif Mohamed',
    agent: 'Seifo',
    tagline: 'Shopify stores, custom websites, dashboards and booking systems for businesses in Egypt and abroad.',
    email: 'seifmohamedbahat@gmail.com',
    phone: '+201012648914',
    whatsapp: '+201012648914',
    instagram: 'seifo.2012',
    linktree: 'https://linktr.ee/Seif0.2012',
    bookingUrl: '',
    website: 'https://seifo-portfolio.vercel.app',
    city: 'Alexandria, Egypt',
    services: 'Shopify stores, custom websites, dashboards, booking systems',
  },
  offer: {
    demoNote: 'Free demo website, built for your business before you pay anything.',
    priceNote: 'The price depends on what the business needs, so I ask a few short questions first, then send one fixed price.',
    deposit: '30–50%',
    delivery: '5–7 days',
    demoTime: 'up to 2–3 days',
    questions: ['What should the website do for you: get calls, take bookings, or sell online?', 'Which pages do you need, and roughly how many services or products?', 'Do you already have a logo, photos and text?', 'Do you own a domain name?', 'One language or two?', 'When do you need it live?'].join('\n'),
  },
  outreach: {
    autoApprove: false,
    dailyEmailCap: 15,
    senderName: 'Seif Mohamed',
    footerAddress: 'Seif Mohamed · Web developer · Alexandria, Egypt',
    followupDays: [3, 7],
    igDailyDraftCap: 30,
  },
  research: {
    dailyEnabled: false,
    presets: [
      { mode: 'email', query: 'dental clinic', location: 'Alexandria, Egypt', max: 20 },
      { mode: 'instagram', query: 'interior design', location: 'Alexandria', max: 20 },
    ],
  },
  site: { repo: '', branch: 'main', configPath: 'site.config.json' },
  clients: { org: '', templateRepo: '' },
  voice: { lang: 'ar-EG', dailyCall: true, callAt: '09:00', phoneCall: false, phone: '+201012648914', elevenVoice: '' },
  ai: { chat: '', writing: '', fast: '', codeOnKey: false },
  computer: { enabled: true },
  signins: { github: false, vercel: false },
  notify: { to: '', push: true, email: { access: true, lead: true, client: true, agent: true, reply: true, payment: true } },
  payments: { methods: [] },
  finance: { rates: {} },
};

function merge<T>(base: T, over: unknown): T {
  if (over && typeof over === 'object' && !Array.isArray(over) && base && typeof base === 'object' && !Array.isArray(base)) {
    const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
    for (const [k, v] of Object.entries(over as Record<string, unknown>)) out[k] = merge((base as Record<string, unknown>)[k], v);
    return out as T;
  }
  return (over === undefined ? base : over) as T;
}

/** What happens to new emails, said the same way everywhere. */
export const sendNote = (s: Settings) => (s.outreach.autoApprove ? 'Auto-approve is on, so the emails go out by themselves, up to your daily cap.' : 'Nothing is sent until you approve it.');

export async function getSettings(): Promise<Settings> {
  const rows = await sql`select key, value from settings`;
  let s: Settings = structuredClone(DEFAULTS);
  for (const r of rows) s = { ...s, [r.key]: merge((s as never)[r.key], r.value) } as Settings;
  return s;
}

export async function saveSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  await sql`insert into settings (key, value) values (${key}, ${sql.json(value as never)})
    on conflict (key) do update set value = excluded.value, updated_at = now()`;
}
