import { env, signins } from '../env';
import { vercelCli } from '../computer-login';
import { jfetch } from './http';

const q = () => (env('VERCEL_TEAM_ID') ? `?teamId=${env('VERCEL_TEAM_ID')}` : '');
const withTeam = (path: string) => `${path}${path.includes('?') ? q().replace('?', '&') : q()}`;
const vc = <T>(path: string, init: RequestInit = {}) =>
  !env('VERCEL_TOKEN') && signins().vercel ? vercelCli<T>(withTeam(path), init.method, init.body as string | undefined) : jfetch<T>(`${process.env.VERCEL_API_BASE || 'https://api.vercel.com'}${withTeam(path)}`, {
    ...init, headers: { authorization: `Bearer ${env('VERCEL_TOKEN')}`, 'content-type': 'application/json', ...(init.headers ?? {}) },
  });

export const user = () => vc<{ user: { username: string } }>('/v2/user');

export const listProjects = async () =>
  (await vc<{ projects: { name: string; targets?: { production?: { alias?: string[]; readyState?: string } } }[] }>('/v9/projects?limit=20')).projects;
