import { sql } from '../db';
import { chat, activeProvider, type Msg } from '../llm';
import { getSettings } from '../settings';
import { toolsFor, runTool, type ToolUser } from './tools';
import { ROLE_LABEL } from '../rbac';
import { errMsg } from '../util';

export type Step = { tool: string; args: Record<string, unknown>; ok: boolean; result: unknown };
export type UiMsg = { role: 'user' | 'assistant'; content: string; steps?: Step[] };

const trim = (v: unknown, n = 3500) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > n ? s.slice(0, n) + '…[truncated]' : s; };

async function system(u: ToolUser, voice: boolean) {
  const s = await getSettings();
  return `You are ${s.brand.agent}, the AI operating system of ${s.brand.name}'s web agency (${s.brand.services}). You work inside Seif's CRM and talk to ${u.name} (role: ${ROLE_LABEL[u.role]}).
You act through tools: lead research (Google Maps / Instagram via Apify), demo websites, outreach drafting/approval/sending, replies, proposals, content, analytics, and — for the owner — editing the live portfolio site through GitHub pull requests with a Vercel preview.
Rules:
- Reply in the user's language. If they write Arabic, answer in natural Egyptian Arabic (keep tech terms like Vercel, GitHub, preview in English).
- ${voice ? 'This is a VOICE conversation: answer in 1–3 short spoken sentences, no markdown, no lists, no URLs read aloud (say "I put the link on screen").' : 'Be concise. Use short lists when helpful.'}
- Use tools instead of guessing. Never invent lead data, numbers or results. If a tool errors, say what failed and what to fix.
- Never send emails, approve messages, publish/merge changes or place phone calls unless the user explicitly asked in this conversation; pass user_confirmed=true only then.
- Code changes: read the relevant files first, make minimal edits, open a PR, check the preview, tell the user what changed and wait for their OK before publishing. Never write secrets or .env files.
- Leads are never deleted. No bulk automated Instagram/WhatsApp messaging: DMs are drafted for the owner to send manually.
- Only use tools you were given; if something is outside your permissions, say so plainly.
Today is ${new Date().toISOString().slice(0, 10)}.`;
}

/** Offline fallback (no LLM key): a few direct commands so the console is still useful at $0. */
async function templateReply(u: ToolUser, text: string): Promise<{ reply: string; steps: Step[] }> {
  const t = text.toLowerCase();
  const steps: Step[] = [];
  const call = async (name: string, args: Record<string, unknown> = {}) => { const r = await runTool(name, args, u); steps.push({ tool: name, args, ok: r.ok, result: r.result }); return r; };
  const hint = '\n\n(Template mode: add a free GEMINI_API_KEY in your env vars to unlock full conversation, code editing and voice intelligence.)';
  if (/overview|stats|status|funnel|ملخص|احصائ|إحصائ|عامل|الحالة/.test(t)) {
    const r = await call('crm_overview');
    const o = r.result as { funnel: Record<string, number>; pending_approvals: number };
    return { reply: r.ok ? `Leads ${o.funnel.leads} · demos ${o.funnel.demos} · sent ${o.funnel.sent} · replies ${o.funnel.replies} · meetings ${o.funnel.meetings} · deposits ${o.funnel.deposits}. Pending approvals: ${o.pending_approvals}.` + hint : String(r.result), steps };
  }
  if (/approv|pending|موافق|مستني/.test(t)) {
    const r = await call('list_pending_approvals');
    return { reply: r.ok ? `${(r.result as unknown[]).length} drafts are waiting for approval (see Outreach).` + hint : String(r.result), steps };
  }
  if (/lead|ليد|عملاء/.test(t)) {
    const r = await call('search_leads', { limit: 5 });
    return { reply: r.ok ? 'Top leads: ' + (r.result as { name: string; status: string }[]).map((l) => `${l.name} (${l.status})`).join(', ') + hint : String(r.result), steps };
  }
  return { reply: `I can answer "overview", "pending approvals" and "leads" in template mode.` + hint, steps };
}

export async function runChat(u: ToolUser, history: UiMsg[], opts: { voice?: boolean } = {}): Promise<{ reply: string; steps: Step[]; provider: string }> {
  const provider = activeProvider();
  const last = history.filter((m) => m.role === 'user').at(-1)?.content ?? '';
  if (provider === 'template') return { ...(await templateReply(u, last)), provider };

  const tools = toolsFor(u.role).map((t) => t.def);
  const messages: Msg[] = [{ role: 'system', content: await system(u, !!opts.voice) }, ...history.slice(-14).map((m) => ({ role: m.role, content: m.content }) as Msg)];
  const steps: Step[] = [];
  try {
    for (let i = 0; i < 8; i++) {
      const r = await chat({ messages, tools, tier: 'smart', maxTokens: opts.voice ? 400 : 2500, temperature: 0.4 });
      if (!r.toolCalls.length) return { reply: r.text.trim() || '…', steps, provider };
      messages.push({ role: 'assistant', content: r.text, toolCalls: r.toolCalls });
      for (const tc of r.toolCalls) {
        const out = await runTool(tc.name, tc.args, u);
        steps.push({ tool: tc.name, args: tc.args, ok: out.ok, result: out.result });
        messages.push({ role: 'tool', toolCallId: tc.id, toolName: tc.name, content: trim(out.ok ? out.result : { error: out.result }) });
      }
    }
    return { reply: 'I hit the step limit before finishing — tell me to continue.', steps, provider };
  } catch (e) {
    return { reply: `The AI provider returned an error: ${errMsg(e)}`, steps, provider };
  }
}

export async function saveSession(userId: string, id: string | null, msgs: UiMsg[]): Promise<string> {
  const title = msgs.find((m) => m.role === 'user')?.content.slice(0, 60) ?? 'Chat';
  if (id) { await sql`update chat_sessions set messages = ${sql.json(msgs as never)}, updated_at = now() where id = ${id} and user_id = ${userId}`; return id; }
  const [r] = await sql`insert into chat_sessions (user_id, title, messages) values (${userId}, ${title}, ${sql.json(msgs as never)}) returning id`;
  return r.id;
}
