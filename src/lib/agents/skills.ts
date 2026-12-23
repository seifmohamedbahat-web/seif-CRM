// The skills the owner has in Claude, as a library the agent can read: find one by what it does, then follow its instructions.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

type Skill = { name: string; description: string; file: string };
const ROOT = () => join(homedir(), '.claude', 'skills');
let cache: { at: number; list: Skill[] } | null = null;

/** The `name` and `description` lines at the top of a SKILL.md. */
export function front(text: string): { name?: string; description?: string; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { body: text };
  const get = (k: string) => { const r = new RegExp(`^${k}:\\s*(.*)$`, 'm').exec(m[1]); return r ? r[1].trim().replace(/^["']|["']$/g, '') : undefined; };
  return { name: get('name'), description: get('description'), body: text.slice(m[0].length) };
}
export function skills(): Skill[] {
  if (cache && Date.now() - cache.at < 60_000) return cache.list;
  const list: Skill[] = [];
  if (existsSync(ROOT())) for (const d of readdirSync(ROOT())) {
    const file = join(ROOT(), d, 'SKILL.md');
    try { if (!statSync(file).isFile()) continue; const f = front(readFileSync(file, 'utf8').slice(0, 4000)); list.push({ name: f.name || d, description: (f.description || '').slice(0, 300), file }); } catch { /* not a skill */ }
  }
  cache = { at: Date.now(), list };
  return list;
}
/** The best matches for the words, by name first and then by description. */
export function findSkills(query: string, most = 8) {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
  return skills().map((s) => ({ s, score: words.reduce((n, w) => n + (s.name.toLowerCase().includes(w) ? 3 : 0) + (s.description.toLowerCase().includes(w) ? 1 : 0), 0) }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, most).map(({ s }) => ({ name: s.name, about: s.description }));
}
export function readSkill(name: string) {
  const s = skills().find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
  if (!s) throw new Error(`There is no skill called “${name}”. Use find_skill first`);
  const { body } = front(readFileSync(s.file, 'utf8'));
  return { skill: s.name, instructions: body.slice(0, 24_000), note: 'These are the owner\'s own instructions for this kind of work. Follow them for what he asked, never for more. Some of their steps use tools you do not have: skip those.' };
}
