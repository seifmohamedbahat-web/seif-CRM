// Edits a site that is already on GitHub: a private copy on this computer, Claude Code changes it, the CRM opens a pull request.
// Claude Code never sees the GitHub token or Git's own folder, and the main branch is never touched.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { sql } from '../db';
import { env } from '../env';
import { getSettings } from '../settings';
import { childEnv, SITES, startBuild } from '../claude-code';
import * as gh from '../integrations/github';
import { agentActor, logActivity, type Actor } from '../activity';
import { errMsg, rand, slugify } from '../util';

export type LiveRepo = { repo: string; scope: gh.Scope; label: string };

/** What can be picked on the Builder page: your repos on GitHub, and the client projects. */
export async function liveRepos(owner: boolean): Promise<{ repos: LiveRepo[]; problem: string }> {
  const s = await getSettings();
  const out = new Map<string, LiveRepo>();
  let problem = '';
  const add = (repo: string, scope: gh.Scope, label = repo) => { if (repo && !out.has(repo.toLowerCase())) out.set(repo.toLowerCase(), { repo, scope, label }); };
  if (owner && env('GITHUB_TOKEN_HQ')) {
    if (s.site.repo) add(s.site.repo, 'hq', `${s.site.repo} (my site)`);
    try { for (const r of await gh.listRepos('hq')) add(r.full_name, 'hq'); } catch (e) { problem = errMsg(e); }
  }
  if (env('GITHUB_TOKEN_CLIENTS')) for (const p of await sql`select repo, name from client_projects where repo is not null order by created_at desc limit 50`) add(p.repo, 'clients', `${p.repo} (${p.name})`);
  return { repos: [...out.values()], problem };
}

const gitDir = (folder: string) => `${folder}.git`;

/** Git with fixed settings: nothing inside the copied site can change what Git runs, and the token is not on the command line. */
function git(folder: string, scope: gh.Scope, args: string[]): Promise<string> {
  const token = env(scope === 'hq' ? 'GITHUB_TOKEN_HQ' : 'GITHUB_TOKEN_CLIENTS');
  if (!token) return Promise.reject(new Error('GitHub is not connected. Connect it in Connections.'));
  const base = process.env.GITHUB_GIT_BASE || 'https://github.com';
  const conf: [string, string][] = [
    [`http.${base}/.extraheader`, `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`],
    ['credential.helper', ''], ['core.hooksPath', process.platform === 'win32' ? 'NUL' : '/dev/null'], ['core.symlinks', 'false'], ['core.autocrlf', 'false'],
    ['core.longpaths', 'true'], ['core.fsmonitor', 'false'], ['commit.gpgsign', 'false'], ['user.name', 'Seifo CRM'], ['user.email', 'seifo-crm@users.noreply.github.com'],
  ];
  const extra: Record<string, string> = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_CONFIG_COUNT: String(conf.length) };
  conf.forEach(([k, v], i) => { extra[`GIT_CONFIG_KEY_${i}`] = k; extra[`GIT_CONFIG_VALUE_${i}`] = v; });
  return new Promise((ok, no) => {
    const child = spawn('git', args, { cwd: existsSync(folder) ? folder : SITES(), env: { ...childEnv(false), ...extra }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill(), 5 * 60_000);
    child.stdout.setEncoding('utf8').on('data', (d: string) => { out += d; });
    child.stderr.setEncoding('utf8').on('data', (d: string) => { err = (err + d).slice(-1500); });
    child.on('error', (e) => { clearTimeout(timer); no((e as NodeJS.ErrnoException).code === 'ENOENT' ? new Error('Git is not installed on this computer.') : e); });
    child.on('close', (code) => { clearTimeout(timer); if (code === 0) ok(out.trim()); else no(new Error(`GitHub: ${err.trim().split('\n').at(-1) || `git stopped (${code})`}`)); });
  });
}
const inCopy = (folder: string) => [`--git-dir=${gitDir(folder)}`, `--work-tree=${folder}`];

type Opts = { model: string; effort: string; useKey: boolean };

export async function editLiveSite(target: { repo: string; scope: gh.Scope }, prompt: string, o: Opts, actor: Actor): Promise<string> {
  const { repo, scope } = target;
  if (!/^\w[\w.-]*\/(?!\.\.?$)[\w.-]+$/.test(repo)) throw new Error('Pick a site');
  if (!prompt.trim()) throw new Error('Say what to change');
  const s = await getSettings();
  const root = join(SITES(), 'live');
  mkdirSync(root, { recursive: true });
  const folder = join(root, `${slugify(repo.split('/')[1]) || 'site'}-${rand(6)}`);
  const branch = scope === 'hq' && repo === s.site.repo && s.site.branch ? ['--branch', s.site.branch] : [];
  await git(folder, scope, ['clone', '--quiet', '--depth', '1', ...branch, `--separate-git-dir=${gitDir(folder)}`, `${process.env.GITHUB_GIT_BASE || 'https://github.com'}/${repo}.git`, folder]);
  rmSync(join(folder, '.git'), { force: true }); // only a pointer file; Git's data stays outside the folder Claude Code can write in
  return run({ repo, scope }, folder, prompt, o, actor, null);
}

/** Another change to the same copy. It lands in the same pull request while that one is still open. */
export async function continueLiveSite(b: { folder: string; repo: string; scope: gh.Scope; session_id: string | null }, prompt: string, o: Opts, actor: Actor): Promise<string> {
  if (!existsSync(gitDir(b.folder))) throw new Error('The copy of this site is gone. Start a new change.');
  const [cr] = await sql`select status from change_requests where branch = ${`seifo/${basename(b.folder)}`} and repo = ${b.repo}`;
  if (cr && cr.status !== 'open') throw new Error('This change is already published. Start a new change so it begins from the live site.');
  return run(b, b.folder, prompt, o, actor, b.session_id);
}

function run(t: { repo: string; scope: gh.Scope }, folder: string, prompt: string, o: Opts, actor: Actor, session: string | null) {
  return startBuild({ kind: 'repo', name: t.repo, repo: t.repo, scope: t.scope, folder, prompt, ...o, session }, actor, () => openPr(t, folder, prompt, actor));
}

async function openPr(t: { repo: string; scope: gh.Scope }, folder: string, prompt: string, actor: Actor) {
  const g = (...a: string[]) => git(folder, t.scope, [...inCopy(folder), '-c', 'core.quotepath=false', ...a]);
  const branch = `seifo/${basename(folder)}`, title = prompt.trim().split('\n')[0].slice(0, 90);
  rmSync(join(folder, '.git'), { recursive: true, force: true });
  await g('add', '-A');
  const files = async (...a: string[]) => (await g('diff', '--name-only', ...a)).split('\n').filter(Boolean);
  const secret = (await files('--cached')).find((f) => /(^|\/)\.env(\.(?!(example|sample|template)$)[^/]*)?$|\.pem$/i.test(f));
  if (secret) throw new Error(`Stopped: ${secret} may hold secrets, so nothing was sent to GitHub.`);
  if ((await files('--cached')).length) await g('commit', '--quiet', '-m', title);
  const base = await g('rev-parse', '--abbrev-ref', 'HEAD'), sha = await g('rev-parse', 'HEAD');
  const changed = await files(`refs/remotes/origin/${base}`, 'HEAD');
  const [open] = await sql`select id, head_sha from change_requests where branch = ${branch} and repo = ${t.repo} and status = 'open'`;
  if (!changed.length || open?.head_sha === sha) throw new Error('Claude Code finished without changing a file, so there is nothing to publish.');
  await g('push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`);
  if (open) { await sql`update change_requests set head_sha = ${sha}, preview_url = null where id = ${open.id}`; return; }
  const summary = `${prompt.trim()}\n\nFiles: ${changed.slice(0, 30).join(', ')}`;
  const pr = await gh.openPr(t.scope, t.repo, branch, base, title, summary);
  const [r] = await sql`insert into change_requests (scope, repo, pr_number, pr_url, branch, head_sha, title, summary, created_by)
    values (${t.scope}, ${t.repo}, ${pr.number}, ${pr.html_url}, ${branch}, ${sha}, ${title}, ${summary}, ${actor.name}) returning id`;
  await logActivity(agentActor('builder'), `opened PR #${pr.number}: ${title}`, 'change_request', r.id, { repo: t.repo, by: actor.name });
}
