// Meta's numbers change slowly and every call to Meta takes a second or more, so a page asks once and everyone who opens it in the next quarter of an hour gets the same answer at once.
// Pages only: the agent and the reports call meta-insights directly and always ask Meta.
import { unstable_cache } from 'next/cache';
import { facebookInsights, instagramInsights } from './integrations/meta-insights';

const KEEP = 15 * 60;
export const instagramNow = unstable_cache(async (from: string | null, to: string | null) => instagramInsights(from, to), ['meta-instagram-insights'], { revalidate: KEEP, tags: ['meta'] });
export const facebookNow = unstable_cache(async (from: string | null, to: string | null) => facebookInsights(from, to), ['meta-facebook-insights'], { revalidate: KEEP, tags: ['meta'] });
