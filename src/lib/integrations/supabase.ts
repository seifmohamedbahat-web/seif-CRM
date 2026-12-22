import { jfetch } from './http';
import { access } from './signin';

/** Your Supabase projects, through a sign-in or a personal access token. Separate from DATABASE_URL, which is the CRM's own database. */
export async function listProjects() {
  const a = await access('supabase');
  return jfetch<{ id: string; name: string; status: string; region: string }[]>('https://api.supabase.com/v1/projects', { headers: { authorization: `Bearer ${a.key ?? a.token}` } });
}
