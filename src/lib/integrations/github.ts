// GitHub, read only: your repositories in My accounts.
import { env } from '../env';
import { jfetch } from './http';

const gh = <T>(path: string) => {
  const token = env('GITHUB_TOKEN_HQ');
  if (!token) throw new Error('GitHub is not connected');
  return jfetch<T>(`https://api.github.com${path}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' } });
};
export const me = () => gh<{ login: string }>('/user');
export const listRepos = () => gh<{ full_name: string; html_url: string; private: boolean; pushed_at: string }[]>('/user/repos?sort=pushed&per_page=50');
