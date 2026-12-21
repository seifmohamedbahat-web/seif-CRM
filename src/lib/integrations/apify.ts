import { env } from '../env';
import { jfetch } from './http';

const base = process.env.APIFY_BASE_URL || 'https://api.apify.com/v2';
const tok = () => {
  const t = env('APIFY_TOKEN');
  if (!t) throw new Error('APIFY_TOKEN is not set (Apify has a free $5/month tier).');
  return t;
};

export const ACTORS = {
  maps: 'compass~crawler-google-places',
  instagram: 'apify~instagram-scraper',
  facebook: 'apify~facebook-pages-scraper',
  linkedin: 'harvestapi~linkedin-company-search', // public company pages, no LinkedIn login
} as const;

export async function startRun(actor: string, input: unknown): Promise<{ id: string; datasetId: string }> {
  const j = await jfetch<{ data: { id: string; defaultDatasetId: string } }>(`${base}/acts/${actor}/runs?token=${tok()}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
  });
  return { id: j.data.id, datasetId: j.data.defaultDatasetId };
}

export async function getRun(id: string): Promise<{ status: string; datasetId: string }> {
  const j = await jfetch<{ data: { status: string; defaultDatasetId: string } }>(`${base}/actor-runs/${id}?token=${tok()}`);
  return { status: j.data.status, datasetId: j.data.defaultDatasetId };
}

export async function getItems<T = Record<string, unknown>>(datasetId: string, limit = 200): Promise<T[]> {
  return jfetch<T[]>(`${base}/datasets/${datasetId}/items?token=${tok()}&clean=true&limit=${limit}`, { timeoutMs: 40000 });
}

export async function whoami() {
  return jfetch<{ data: { username: string } }>(`${base}/users/me?token=${tok()}`);
}
