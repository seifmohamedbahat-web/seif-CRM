import { env } from '../env';
import { jfetch } from './http';

/** Two scopes on purpose: HQ (your site/CRM) and CLIENTS (client org only). Client-builder role only ever gets CLIENTS. */
export type Scope = 'hq' | 'clients';
const token = (s: Scope) => {
  const t = env(s === 'hq' ? 'GITHUB_TOKEN_HQ' : 'GITHUB_TOKEN_CLIENTS');
  if (!t) throw new Error(`GITHUB_TOKEN_${s.toUpperCase()} is not set`);
  return t;
};
const gh = <T>(s: Scope, path: string, init: RequestInit = {}) =>
  jfetch<T>(`${process.env.GITHUB_API_BASE || 'https://api.github.com'}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token(s)}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json', ...(init.headers ?? {}) },
  });

export const me = (s: Scope) => gh<{ login: string }>(s, '/user');

export const listRepos = (s: Scope) => gh<{ full_name: string; html_url: string; private: boolean; pushed_at: string }[]>(s, '/user/repos?sort=pushed&per_page=50');

export async function listFiles(s: Scope, repo: string, ref: string, dir = ''): Promise<{ path: string; type: string; size: number }[]> {
  const j = await gh<{ path: string; type: string; size: number }[] | { path: string; type: string; size: number }>(s, `/repos/${repo}/contents/${dir}?ref=${encodeURIComponent(ref)}`);
  return Array.isArray(j) ? j.map(({ path, type, size }) => ({ path, type, size })) : [j];
}

export async function readFile(s: Scope, repo: string, ref: string, path: string): Promise<{ content: string; sha: string }> {
  const j = await gh<{ content: string; sha: string; encoding: string }>(s, `/repos/${repo}/contents/${path}?ref=${encodeURIComponent(ref)}`);
  return { content: Buffer.from(j.content, 'base64').toString('utf8'), sha: j.sha };
}

export type FileChange = { path: string; content: string | null }; // content null → delete

/** Branch → commit files → open PR. Never touches the base branch directly. Vercel then builds a preview for the PR. */
export async function proposeChanges(s: Scope, repo: string, base: string, title: string, body: string, changes: FileChange[]) {
  const baseRef = await gh<{ object: { sha: string } }>(s, `/repos/${repo}/git/ref/heads/${base}`);
  const branch = `seifo/${Date.now().toString(36)}`;
  await gh(s, `/repos/${repo}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: baseRef.object.sha }) });
  for (const c of changes) {
    let sha: string | undefined;
    try { sha = (await readFile(s, repo, branch, c.path)).sha; } catch { /* new file */ }
    if (c.content === null) {
      if (sha) await gh(s, `/repos/${repo}/contents/${c.path}`, { method: 'DELETE', body: JSON.stringify({ message: `Remove ${c.path}`, sha, branch }) });
    } else {
      await gh(s, `/repos/${repo}/contents/${c.path}`, { method: 'PUT', body: JSON.stringify({ message: `Update ${c.path}`, content: Buffer.from(c.content).toString('base64'), sha, branch }) });
    }
  }
  const pr = await openPr(s, repo, branch, base, title, body);
  return { number: pr.number, url: pr.html_url, branch, sha: pr.head.sha };
}

export const openPr = (s: Scope, repo: string, branch: string, base: string, title: string, body: string) =>
  gh<{ number: number; html_url: string; head: { sha: string } }>(s, `/repos/${repo}/pulls`, {
    method: 'POST', body: JSON.stringify({ title, body: `${body}\n\n_Opened by Seifo (CRM agent). Review the Vercel preview, then Publish._`, head: branch, base }),
  });

/** Vercel's GitHub integration reports each preview as a deployment status; read the URL back from there. */
export async function previewUrl(s: Scope, repo: string, sha: string): Promise<{ state: string; url: string | null }> {
  const deps = await gh<{ id: number }[]>(s, `/repos/${repo}/deployments?sha=${sha}&per_page=5`);
  for (const d of deps) {
    const st = await gh<{ state: string; environment_url?: string; target_url?: string }[]>(s, `/repos/${repo}/deployments/${d.id}/statuses?per_page=1`);
    if (st[0]) return { state: st[0].state, url: st[0].environment_url || st[0].target_url || null };
  }
  return { state: 'pending', url: null };
}

export const mergePr = (s: Scope, repo: string, n: number) =>
  gh<{ merged: boolean; sha: string }>(s, `/repos/${repo}/pulls/${n}/merge`, { method: 'PUT', body: JSON.stringify({ merge_method: 'squash' }) });

/** Revert = new PR that restores every file touched by a merged PR to its pre-merge content. */
export async function revertPr(s: Scope, repo: string, n: number) {
  const pr = await gh<{ merge_commit_sha: string; title: string; base: { ref: string } }>(s, `/repos/${repo}/pulls/${n}`);
  const files = await gh<{ filename: string; status: string }[]>(s, `/repos/${repo}/pulls/${n}/files?per_page=100`);
  const commit = await gh<{ parents: { sha: string }[] }>(s, `/repos/${repo}/commits/${pr.merge_commit_sha}`);
  const parent = commit.parents[0].sha;
  const changes: FileChange[] = [];
  for (const f of files) {
    if (f.status === 'added') changes.push({ path: f.filename, content: null });
    else { try { changes.push({ path: f.filename, content: (await readFile(s, repo, parent, f.filename)).content }); } catch { /* skip */ } }
  }
  return proposeChanges(s, repo, pr.base.ref, `Revert: ${pr.title}`, `Reverts #${n}.`, changes);
}

export async function createFromTemplate(s: Scope, template: string, owner: string, name: string, isPrivate = true) {
  return gh<{ full_name: string; html_url: string; default_branch: string }>(s, `/repos/${template}/generate`, {
    method: 'POST', body: JSON.stringify({ owner, name, private: isPrivate, include_all_branches: false }),
  });
}

export async function putFile(s: Scope, repo: string, branch: string, path: string, content: string, message: string) {
  let sha: string | undefined;
  try { sha = (await readFile(s, repo, branch, path)).sha; } catch { /* new */ }
  return gh(s, `/repos/${repo}/contents/${path}`, { method: 'PUT', body: JSON.stringify({ message, content: Buffer.from(content).toString('base64'), sha, branch }) });
}
