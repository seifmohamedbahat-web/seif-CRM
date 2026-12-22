import clsx, { type ClassValue } from 'clsx';

export const cn = (...a: ClassValue[]) => clsx(a);

export function slugify(s: string): string {
  const base = s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9؀-ۿ]+/g, '-')
    .replace(/^-+|-+$/g, '');
  // Arabic names fall back to a neutral slug so URLs stay ASCII.
  const ascii = base.replace(/[؀-ۿ]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return (ascii || 'biz').slice(0, 40);
}

export const rand = (n = 4) => Math.random().toString(36).slice(2, 2 + n);

export function timeAgo(iso?: string | Date | null): string {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 0) return 'soon';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Dates are shown in Cairo time wherever the server runs. */
export const TZ = 'Africa/Cairo';
export const fmtDate = (iso?: string | Date | null) =>
  iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: TZ }) : '—';

export const money = (n: number | string, cur = 'EGP') =>
  `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${cur}`;
/** Totals per currency. Different currencies are never added together. */
export const sums = (rows?: { currency: string; total: number }[] | null, empty = '—') => (rows?.length ? rows.map((r) => money(r.total, r.currency)).join(' + ') : empty);

export const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
export const extractEmails = (t?: string | null) => Array.from(new Set((t?.match(EMAIL_RE) ?? []).map((e) => e.toLowerCase())));
export const PHONE_RE = /(\+?\d[\d\s().-]{7,}\d)/;
export const extractPhone = (t?: string | null) => t?.match(PHONE_RE)?.[1]?.replace(/[^\d+]/g, '') ?? null;

export const SOCIAL_HOSTS = /(instagram|facebook|fb|linktr\.ee|linktree|beacons|wa\.me|whatsapp|tiktok|t\.me|bio\.link|campsite|taplink|lnk\.bio|msha\.ke)/i;
export const isRealWebsite = (url?: string | null) => !!url && !SOCIAL_HOSTS.test(url);

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Services wrap their reason in JSON. This is the sentence in it. */
export const plainError = (e: unknown) => (errMsg(e).match(/"(?:message|details|error)"\s*:\s*"([^"]+)/)?.[1] ?? errMsg(e)).replace(/\s+/g, ' ').slice(0, 300);
