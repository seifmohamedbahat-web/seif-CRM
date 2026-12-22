import { Tag } from './ui';
import { DEAL_STATUS, DEAL_TONE } from '@/lib/deal-status';
import type { SiteAndDeal } from '@/lib/deals';
import { money } from '@/lib/util';

const A = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer" className="whitespace-nowrap text-brand-400 hover:underline">{children}</a>;
const open = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u}`);

/** The demo, the website and the deal of a lead, the same on every list. `price`: only the owner sees amounts. */
export function SiteLinks({ s, price }: { s: SiteAndDeal; price: boolean }) {
  const own = s.has_website && s.website ? open(s.website) : null;
  if (!s.demo_slug && !own && !s.live_url && !s.deal_status) return <span className="text-xs text-white/50">No demo or deal yet</span>;
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
      {s.demo_slug && <span className="whitespace-nowrap"><A href={`/demo/${s.demo_slug}?preview=1`}>Demo</A> <span className="text-white/55">{s.demo_views === 1 ? '1 view' : `${s.demo_views ?? 0} views`}</span></span>}
      {s.live_url && <A href={s.live_url}>Live site</A>}
      {own && own !== s.live_url && <A href={own}>Old website</A>}
      {s.deal_status && <span className="whitespace-nowrap"><Tag tone={DEAL_TONE[s.deal_status]}>{DEAL_STATUS[s.deal_status]}</Tag>{price && !!s.deal_price && <span className="ml-1.5 tabular-nums text-white/75">{money(s.deal_price, s.deal_currency ?? 'EGP')}{s.deal_status !== 'offer' && s.deal_status !== 'lost' && <span className="text-white/55">{(s.deal_paid ?? 0) >= s.deal_price ? ', paid' : `, ${money(s.deal_paid ?? 0, s.deal_currency ?? 'EGP')} paid`}</span>}</span>}</span>}
    </div>
  );
}
