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

/** Create a Vercel project linked to a GitHub repo (the repo must be accessible to the Vercel GitHub app). */
export async function createProject(name: string, repo: string, framework?: string) {
  const j = await vc<{ id: string; name: string }>('/v10/projects', {
    method: 'POST', body: JSON.stringify({ name, framework: framework ?? null, gitRepository: { type: 'github', repo } }),
  });
  return { id: j.id, name: j.name, url: `https://${j.name}.vercel.app` };
}

export async function latestDeployment(projectName: string) {
  const j = await vc<{ deployments: { url: string; state: string; created: number }[] }>(`/v6/deployments?projectId=${encodeURIComponent(projectName)}&limit=1`);
  return j.deployments[0] ?? null;
}

export const listProjects = async () =>
  (await vc<{ projects: { name: string; targets?: { production?: { alias?: string[]; readyState?: string } } }[] }>('/v9/projects?limit=20')).projects;
