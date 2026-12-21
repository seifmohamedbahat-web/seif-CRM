import { env } from '../env';
import { jfetch } from './http';

/** Your Supabase projects, through a personal access token. Separate from DATABASE_URL, which is the CRM's own database. */
export const listProjects = () =>
  jfetch<{ id: string; name: string; status: string; region: string }[]>('https://api.supabase.com/v1/projects', { headers: { authorization: `Bearer ${env('SUPABASE_ACCESS_TOKEN')}` } });
