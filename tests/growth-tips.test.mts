// The tips written from your own numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { growthTips } = await import('../src/lib/growth-tips');

const base = {
  followers: { instagram: 2407, facebook: 4 },
  audience: { age: [{ name: '25-34', value: 50 }, { name: '18-24', value: 30 }], gender: [{ name: 'F', value: 70 }, { name: 'M', value: 30 }], city: [{ name: 'Cairo, Egypt', value: 40 }, { name: 'Alexandria, Egypt', value: 10 }], country: [{ name: 'EG', value: 90 }] },
  weekdays: [{ name: 'Friday, 5 posts', value: 900 }, { name: 'Monday, 1 post', value: 2000 }], hours: [{ name: '21:00, 4 posts', value: 800 }],
  kinds: [{ name: 'Instagram reel, 8 posts', value: 1200 }, { name: 'Instagram post, 3 posts', value: 300 }],
  numbers: { reach: 4496, engaged: 328, profileViews: 1210, linkTaps: 43, views: 23275 }, posts: { instagram: 5, facebook: 5 }, days: 30,
};

test('the audience tip names who watches and where', () => {
  const t = growthTips(base).find((x) => x.title === 'Your audience today');
  assert.ok(t); assert.match(t.body, /women \(70%\)/); assert.match(t.body, /aged 25-34/); assert.match(t.body, /Cairo/);
});

test('the best day ignores a day with one post', () => {
  const t = growthTips(base).find((x) => x.title === 'When to post');
  assert.ok(t); assert.match(t.body, /Friday/); assert.doesNotMatch(t.body, /Monday/); assert.match(t.body, /21:00/);
});

test('reels against posts, link taps, an empty Facebook Page and a low posting rate are all said', () => {
  const titles = growthTips(base).map((x) => x.title);
  for (const w of ['What to post more of', 'People visit, but few tap', 'You reach beyond your followers', 'Post more often', 'Your Facebook Page is almost empty']) assert.ok(titles.includes(w), w);
  assert.ok(growthTips(base).length <= 8);
});

test('nothing is invented when there are no numbers', () => {
  assert.deepEqual(growthTips({ followers: { instagram: null, facebook: null }, audience: null, weekdays: [], hours: [], kinds: [], numbers: { reach: null, engaged: null, profileViews: null, linkTaps: null, views: null }, posts: { instagram: 0, facebook: 0 }, days: 30 }), []);
});
