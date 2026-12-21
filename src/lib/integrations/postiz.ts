import { env } from '../env';
import { jfetch } from './http';

export const postizConfigured = () => !!env('POSTIZ_URL') && !!env('POSTIZ_API_KEY');
const base = () => env('POSTIZ_URL').replace(/\/$/, '') + '/public/v1';
const H = () => ({ authorization: env('POSTIZ_API_KEY'), 'content-type': 'application/json' });

export const integrations = () => jfetch<{ id: string; name: string; identifier: string }[]>(`${base()}/integrations`, { headers: H() });

export async function schedule(integrationId: string, identifier: string, content: string, images: string[], date: Date) {
  return jfetch(`${base()}/posts`, {
    method: 'POST', headers: H(),
    body: JSON.stringify({
      type: 'schedule', date: date.toISOString(), shortLink: false, tags: [],
      posts: [{ integration: { id: integrationId }, value: [{ content, image: images.map((u) => ({ id: u, path: u })) }], settings: { __type: identifier } }],
    }),
  });
}
