import { jfetch } from './http';
import { access } from './signin';

const base = process.env.APIFY_BASE_URL || 'https://api.apify.com/v2';
/** A pasted token and a sign-in go the same way. */
const api = async <T>(path: string, init: RequestInit & { timeoutMs?: number } = {}) => {
  const a = await access('apify');
  return jfetch<T>(base + path, { ...init, headers: { authorization: `Bearer ${a.key ?? a.token}`, 'content-type': 'application/json' } });
};

export const ACTORS = {
  maps: 'compass~crawler-google-places',
  instagram: 'apify~instagram-scraper',
  facebook: 'apify~facebook-pages-scraper',
  linkedin: 'harvestapi~linkedin-company-search', // public company pages, no LinkedIn login
} as const;

export async function startRun(actor: string, input: unknown): Promise<{ id: string; datasetId: string }> {
  const j = await api<{ data: { id: string; defaultDatasetId: string } }>(`/acts/${actor}/runs`, { method: 'POST', body: JSON.stringify(input) });
  return { id: j.data.id, datasetId: j.data.defaultDatasetId };
}

export async function getRun(id: string): Promise<{ status: string; datasetId: string }> {
  const j = await api<{ data: { status: string; defaultDatasetId: string } }>(`/actor-runs/${id}`);
  return { status: j.data.status, datasetId: j.data.defaultDatasetId };
}

export const getItems = <T = Record<string, unknown>>(datasetId: string, limit = 200) => api<T[]>(`/datasets/${datasetId}/items?clean=true&limit=${limit}`, { timeoutMs: 40000 });

export const whoami = () => api<{ data: { username: string } }>('/users/me');
