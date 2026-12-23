// What to do next, written from your own numbers: who watches, when they watch, what they like, where they leave. Nothing here is a guess about other accounts.
export type Slice = { name: string; value: number };
export type TipInput = {
  followers: { instagram: number | null; facebook: number | null };
  audience: { age: Slice[]; gender: Slice[]; city: Slice[]; country: Slice[] } | null;
  /** From the saved posts, best first; the name ends with ", N posts". */
  weekdays: Slice[]; hours: Slice[]; kinds: Slice[];
  numbers: { reach: number | null; engaged: number | null; profileViews: number | null; linkTaps: number | null; views: number | null };
  posts: { instagram: number; facebook: number };
  days: number;
  countryName?: (code: string) => string;
  /** One network only: the tips of the other one are left out. */
  focus?: 'instagram' | 'facebook';
};
export type Tip = { title: string; body: string };

const total = (s: Slice[]) => s.reduce((n, x) => n + x.value, 0);
const share = (s: Slice[], x: Slice | undefined) => (x && total(s) ? Math.round((x.value / total(s)) * 100) : 0);
const top = (s: Slice[]) => [...s].sort((a, b) => b.value - a.value)[0];
const label = (n: string) => n.replace(/,\s*\d+\s+posts?$/, '').trim();
const count = (n: string) => Number(n.match(/,\s*(\d+)\s+posts?$/)?.[1] ?? 0);
const num = (n: number) => n.toLocaleString('en-US');
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

/** At most eight short tips, the strongest first. Each one says what the numbers show and what to do about it. */
export function growthTips(i: TipInput): Tip[] {
  const out: Tip[] = [];
  const { audience: a, numbers: n } = i;

  if (a && (a.age.length || a.gender.length || a.city.length)) {
    const age = top(a.age), gender = top(a.gender), city = top(a.city), nation = top(a.country);
    const parts = [
      gender && share(a.gender, gender) >= 55 ? `${gender.name === 'F' ? 'women' : gender.name === 'M' ? 'men' : 'people who did not say'} (${share(a.gender, gender)}%)` : '',
      age ? `aged ${age.name} (${share(a.age, age)}%)` : '',
      city ? `in ${city.name.split(',')[0]} (${share(a.city, city)}%)` : nation ? `in ${i.countryName?.(nation.name) ?? nation.name} (${share(a.country, nation)}%)` : '',
    ].filter(Boolean);
    if (parts.length) out.push({ title: 'Your audience today', body: `Most of the people who follow you are ${parts.join(', ')}. Write every hook for them: their words, their examples, their problems. If this is not the client you want, change what you post, because Instagram shows your posts to people who look like the ones who already watch.` });
  }

  const day = i.weekdays.find((d) => count(d.name) >= 2), hour = i.hours.find((h) => count(h.name) >= 2);
  if (day || hour) out.push({ title: 'When to post', body: `Your posts got the most views ${[day && `on ${label(day.name)}`, hour && `around ${label(hour.name)}, Cairo time`].filter(Boolean).join(' ')}. Post at that time for the next two weeks and compare. ${Math.min(count(day?.name ?? '') || 99, count(hour?.name ?? '') || 99) < 4 ? 'This comes from only a few posts, so treat it as a test, not a rule.' : ''}`.trim() });

  const k = i.kinds[0], last = i.kinds[i.kinds.length - 1];
  if (k && last && i.kinds.length > 1 && k.value > last.value * 1.3) out.push({ title: 'What to post more of', body: `${label(k.name)} gets ${num(k.value)} views each, against ${num(last.value)} for ${label(last.name)}. Make more of the first kind, and use the second only when the idea needs it.` });

  if (n.reach && n.profileViews) {
    const visit = pct(n.profileViews, n.reach), taps = n.linkTaps !== null ? pct(n.linkTaps, n.profileViews) : null;
    if (taps !== null && n.profileViews > 100 && taps < 6) out.push({ title: 'People visit, but few tap', body: `${num(n.profileViews)} people opened your profile, and only ${num(n.linkTaps ?? 0)} (${taps}%) tapped your link. Put one clear action in the bio ("Book a free 15 minutes") with a single link, pin your best three posts, and end every video by telling people to open the profile.` });
    else if (visit < 10) out.push({ title: 'Few people open your profile', body: `Only ${visit}% of the people who saw your content opened your profile. End each video with a reason to see more: a series name, "part 2 on my profile", or an offer.` });
  }

  if (n.reach && i.followers.instagram) {
    const r = Math.round((n.reach / i.followers.instagram) * 100);
    out.push(r >= 100
      ? { title: 'You reach beyond your followers', body: `You reached ${num(n.reach)} people with ${num(i.followers.instagram)} followers (${r}%). That means strangers see you. Turn them into followers: ask for the follow in the first five seconds of the best videos and reply to comments from new people.` }
      : { title: 'Most followers do not see you', body: `You reached ${num(n.reach)} people with ${num(i.followers.instagram)} followers (${r}%). Post more often and make the first two seconds stronger, so Instagram shows you to more than the people who already follow you.` });
  }

  if (n.reach && n.engaged !== null) {
    const e = pct(n.engaged, n.reach);
    out.push(e >= 5 ? { title: 'People react to what you post', body: `${e}% of the people reached did something (like, comment, share, save). That is a good rate, so keep the format and raise the volume: more posts, the same quality.` } : { title: 'Raise the reactions', body: `${e}% of the people reached did something. Ask one question at the end of the video that is easy to answer in a comment, and give a reason to save or share it (a checklist, a price, a step by step).` });
  }

  const weekly = (i.posts.instagram / Math.max(1, i.days)) * 7;
  if (i.posts.instagram && weekly < 3) out.push({ title: 'Post more often', body: `You posted ${i.posts.instagram} times on Instagram in ${i.days} days, about ${Math.round(weekly * 10) / 10} a week. Accounts that grow post three to five reels a week. Film three at once on one day.` });

  if (i.focus !== 'instagram' && i.followers.facebook !== null && i.followers.instagram && i.followers.facebook < i.followers.instagram * 0.05) out.push({ title: 'Your Facebook Page is almost empty', body: `The Page has ${num(i.followers.facebook)} followers, and Instagram has ${num(i.followers.instagram)}. Share every reel on both (it costs nothing), invite your Instagram followers to the Page once, and put the Page link in the Instagram bio.` });

  if (i.focus === 'facebook' && i.followers.facebook !== null && i.followers.facebook < 100) out.push({ title: 'Grow the Page first', body: `The Page has ${num(i.followers.facebook)} followers, so almost nobody sees a post. Share every Instagram reel on it, invite the people who already follow you on Instagram once, and put the Page link in your bio. Numbers here will only mean something after a few hundred followers.` });
  return out.slice(0, 8);
}
