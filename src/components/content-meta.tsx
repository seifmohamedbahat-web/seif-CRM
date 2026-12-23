import Link from 'next/link';
import { Lightbulb } from 'lucide-react';
import { Card, CardHead, Stat, Stats } from '@/components/ui';
import { Columns, Rows } from '@/components/charts';
import { FB_NUMBERS, IG_NUMBERS } from '@/lib/integrations/meta-insights';
import { facebookNow, instagramNow } from '@/lib/meta-cache';
import { metaCompare } from '@/lib/stats-meta';
import { growthTips } from '@/lib/growth-tips';
import { nice, type Range } from '@/lib/range';

const n = (v: number | null | undefined) => (v === null || v === undefined ? 'n/a' : v.toLocaleString('en-US'));
const countries = new Intl.DisplayNames(['en'], { type: 'region' });
const country = (c: string) => (/^[A-Z]{2}$/.test(c) ? countries.of(c) ?? c : c);
const read = (x: { name: string; value: number | null }[] | undefined, k: string) => x?.find((v) => v.name === k)?.value ?? null;

/** What Meta says about both accounts, who your audience is, when they watch, and what to do about it. It opens after the page, so the page itself never waits for Meta. */
export async function ContentMeta({ range, net }: { range: Range; net?: 'instagram' | 'facebook' }) {
  const [ig, fb, cmp] = await Promise.all([net === 'facebook' ? null : instagramNow(range.from, range.to).catch(() => null), net === 'instagram' ? null : facebookNow(range.from, range.to).catch(() => null), metaCompare(range, net)]);
  if (!ig && !fb) return <Card><div className="p-5 text-sm text-white/70">Meta is not connected, or it gave no {net ? (net === 'instagram' ? 'Instagram' : 'Facebook') : 'Instagram and Facebook'} numbers. Connect it in <Link href="/settings/connectors" className="underline">Connectors</Link>.</div></Card>;
  const tips = growthTips({
    followers: { instagram: ig?.followers ?? null, facebook: fb?.followers ?? null }, audience: ig?.audience ?? null,
    weekdays: cmp.weekdays, hours: cmp.hours, kinds: cmp.kinds,
    numbers: { reach: read(ig?.numbers, 'reach'), engaged: read(ig?.numbers, 'accounts_engaged'), profileViews: read(ig?.numbers, 'profile_views'), linkTaps: read(ig?.numbers, 'website_clicks'), views: read(ig?.numbers, 'views') },
    posts: { instagram: cmp.instagram.posts, facebook: cmp.facebook.posts }, days: ig?.days ?? fb?.days ?? 30, countryName: country, focus: net,
  });
  return (
    <div className="space-y-4">
      {ig && (
        <>
          <Stats>
            <Stat label="Instagram: views" value={n(read(ig.numbers, 'views'))} hint={`Last ${ig.days} days, from Meta`} /><Stat label="People reached" value={n(read(ig.numbers, 'reach'))} hint={ig.followers ? `${n(ig.followers)} followers` : undefined} />
            <Stat label="Profile visits" value={n(read(ig.numbers, 'profile_views'))} hint="People who opened your profile" /><Stat label="Taps on your link" value={n(read(ig.numbers, 'website_clicks'))} hint="From your profile to your site" />
          </Stats>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Card><CardHead title="What people did" sub="Instagram" /><div className="p-5"><Rows empty="Meta did not give these numbers" rows={ig.numbers.filter((x) => x.value !== null && ['total_interactions', 'likes', 'comments', 'shares', 'saves', 'reposts'].includes(x.name)).map((x) => ({ name: IG_NUMBERS[x.name as keyof typeof IG_NUMBERS], value: x.value ?? 0 }))} /></div></Card>
            <Card><CardHead title="Reach each day" sub="People who saw your content" /><div className="p-5">{ig.series.length ? <Columns label="Instagram reach each day" points={ig.series.map((s) => ({ key: s.day, label: nice(s.day, false), values: { reach: s.value } }))} series={[{ key: 'reach', name: 'Reach' }]} /> : <p className="py-6 text-center text-xs text-white/60">No daily numbers from Meta yet</p>}</div></Card>
          </div>
        </>
      )}
      {fb && (
        <Card><CardHead title="Facebook Page" sub={`Last ${fb.days} days, from Meta${fb.followers !== null ? `. ${n(fb.followers)} followers` : ''}`} />
          <div className="p-5"><Rows empty="Meta did not give Facebook numbers" rows={fb.numbers.filter((x) => x.value !== null).map((x) => ({ name: FB_NUMBERS[x.name as keyof typeof FB_NUMBERS], value: x.value ?? 0 }))} /></div>
        </Card>
      )}
      {ig && (
        <div className="grid items-start gap-4 lg:grid-cols-4">
          <Card><CardHead title="Audience: age" sub="Instagram followers" /><div className="p-5"><Rows empty="Meta shows this from 100 followers" rows={ig.audience.age} /></div></Card>
          <Card><CardHead title="Audience: gender" sub="Instagram followers" /><div className="p-5"><Rows empty="Meta shows this from 100 followers" rows={ig.audience.gender.map((g) => ({ ...g, name: g.name === 'F' ? 'Women' : g.name === 'M' ? 'Men' : 'Not said' }))} /></div></Card>
          <Card><CardHead title="Audience: cities" sub="Instagram followers" /><div className="p-5"><Rows empty="No city numbers yet" rows={ig.audience.city} /></div></Card>
          <Card><CardHead title="Audience: countries" sub="Instagram followers" /><div className="p-5"><Rows empty="No country numbers yet" rows={ig.audience.country.map((c) => ({ ...c, name: country(c.name) }))} /></div></Card>
        </div>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card><CardHead title="Best day to post" sub="Views of a post, on average" /><div className="p-5"><Rows empty="No posts in these dates" rows={cmp.weekdays} /></div></Card>
        <Card><CardHead title="Best hour to post" sub="Views of a post, Cairo time" /><div className="p-5"><Rows empty="No posts in these dates" rows={cmp.hours} /></div></Card>
        <Card><CardHead title="Which kind wins" sub="Views of a post, on average" /><div className="p-5"><Rows empty="No posts in these dates" rows={cmp.kinds} /></div></Card>
      </div>
      {tips.length > 0 && (
        <Card><CardHead title="How to reach your audience" sub="Written from your own numbers above" />
          <ul className="divide-y divide-line">{tips.map((t) => <li key={t.title} className="flex gap-3 px-5 py-4"><Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" aria-hidden /><div><div className="text-sm font-medium">{t.title}</div><p className="mt-1 text-sm text-white/70">{t.body}</p></div></li>)}</ul>
        </Card>
      )}
    </div>
  );
}

/** What shows while Meta answers. */
export function ContentMetaWait() {
  return <div className="space-y-4" aria-busy="true"><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="card h-[104px] animate-pulse border-brand/30" />)}</div><div className="card h-48 animate-pulse border-brand/30" /><p className="text-center text-xs text-white/50">Reading Instagram and Facebook…</p></div>;
}
