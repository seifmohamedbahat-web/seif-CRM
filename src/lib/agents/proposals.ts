import { sql } from '../db';
import { askJson } from '../llm';
import { getSettings } from '../settings';
import { logActivity, type Actor } from '../activity';

export const PORTFOLIO = [
  { name: 'Caldo 91', url: 'https://caldo91.com', type: 'Shopify store', desc: 'Shopify store with a custom storefront design.' },
  { name: 'Almaamary', url: 'https://almaamary.vercel.app', type: 'Custom code', desc: 'Custom coded website with a responsive layout.' },
  { name: 'Seif Mohamed portfolio', url: 'https://seifo-portfolio.vercel.app', type: 'Custom code', desc: 'Portfolio built with React, Vite and Tailwind.' },
];

type P = { title: string; extracted: { requirements: string[]; budget: string; problem: string }; proposal: string; fiverr_version: string; screening_answers: string; picks: string[] };

export async function writeProposal(inp: { platform: 'upwork' | 'fiverr' | 'other'; jobText: string; questions?: string; budget?: string }, actor: Actor) {
  const s = await getSettings();
  const ai = await askJson<P>(
    `You write freelance proposals for ${s.brand.name}, a web developer (${s.brand.services}) based in ${s.brand.city}.
Return JSON {"title":string,"extracted":{"requirements":string[],"budget":string,"problem":string},"proposal":string,"fiverr_version":string,"screening_answers":string,"picks":string[]}.
proposal: FIRST line addresses the client's real problem (not "Hello I am..."). Then similar past work from the portfolio given (use ONLY those, with their links), 3 short steps, timeline, a price suggestion only if a budget is stated, ONE closing question. Under 180 words. No filler, no claims you cannot back up.
fiverr_version: under 90 words. screening_answers: answer each screening question briefly, numbered; empty if none. picks: names of 2-3 portfolio pieces used.`,
    JSON.stringify({ platform: inp.platform, job: inp.jobText.slice(0, 5000), screening_questions: inp.questions, budget: inp.budget, portfolio: PORTFOLIO }), 'smart');
  const first = inp.jobText.split(/[.\n]/)[0].slice(0, 140);
  const valid = ai && typeof ai.proposal === 'string' && ai.proposal.length > 40;
  const p: P = valid ? { title: ai!.title || inp.jobText.slice(0, 80), extracted: ai!.extracted ?? { requirements: [], budget: inp.budget ?? '', problem: '' }, proposal: ai!.proposal, fiverr_version: ai!.fiverr_version ?? '', screening_answers: typeof ai!.screening_answers === 'string' ? ai!.screening_answers : JSON.stringify(ai!.screening_answers ?? ''), picks: Array.isArray(ai!.picks) ? ai!.picks : [] } : {
    title: first,
    extracted: { requirements: [], budget: inp.budget ?? '', problem: first },
    proposal: `You need: ${first}.\n\nI've built similar work — ${PORTFOLIO[1].name} (${PORTFOLIO[1].url}) and ${PORTFOLIO[0].name} (${PORTFOLIO[0].url}).\n\nHow I'd approach it:\n1. Confirm scope and must-haves\n2. Build a first version you can click through\n3. Revise with you, then launch\n\nTimeline depends on scope — usually a first version within a few days.\n\nWhat's the one thing this project must get right?\n\n— ${s.brand.name}`,
    fiverr_version: `Hi! I can help with: ${first}. Similar work: ${PORTFOLIO[1].url}. Want to share the must-haves so I can confirm scope and timeline?`,
    screening_answers: inp.questions ? '(Add an LLM key to auto-answer screening questions.)' : '',
    picks: [PORTFOLIO[1].name, PORTFOLIO[0].name],
  };
  const [row] = await sql`insert into proposals (platform, job_title, job_text, screening_questions, budget, extracted, proposal, fiverr_version, screening_answers, portfolio_picks, created_by)
    values (${inp.platform}, ${p.title}, ${inp.jobText}, ${inp.questions ?? null}, ${inp.budget ?? null}, ${sql.json(p.extracted as never)}, ${p.proposal}, ${p.fiverr_version}, ${p.screening_answers}, ${sql.json(p.picks as never)}, ${actor.name}) returning id`;
  await logActivity(actor, 'wrote proposal (draft — never auto-submitted)', 'proposal', row.id);
  return { id: row.id as string, ...p };
}
