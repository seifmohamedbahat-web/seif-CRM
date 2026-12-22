// What Seifo says after a step got its yes, and when a task on the laptop may begin without one. For the page, the voice and the server.
type Did = { ok: boolean; data?: unknown; error?: string };
export type Next = { tool: string; args: Record<string, unknown>; confirm: string };

/** Tools that bring back no words of other people. */
const CALM = /^computer_(open_app|open_website|control|type|info|stop)$/, TASKS = /^computer_(do|press)$/;
/** After anything else, words that were read could be behind the next task. So then it waits for a yes. `now` = since the owner last spoke, `before` = earlier in the conversation. */
export const nothingRead = (now: { tool: string }[], before: { tool: string }[]) => now.every((s) => CALM.test(s.tool)) && before.every((s) => CALM.test(s.tool) || TASKS.test(s.tool));

const WHY: [RegExp, string][] = [
  [/said stop/, 'وقفت زي ما قلت.'],
  [/moved the mouse/, 'وقفت علشان حرّكت الماوس.'],
  [/password box/, 'وقفت عند خانة باسورد، ودي بتاعتك إنت.'],
  [/card number/, 'وقفت علشان فيه رقم كارت، ودي حاجة بتاعتك إنت.'],
  [/^In front is/, 'وقفت علشان اللي قدامي شاشة مش بلمسها: باسوردات أو فلوس أو أوامر أو الـ CRM نفسه.'],
  [/more steps than allowed/, 'خدت خطوات كتير وماخلصتش. قولهالي على خطوات أصغر.'],
  [/gave no answer/, 'الـ AI ماردّش كويس. جرّب تاني كمان شوية.'],
];

/** A task can end before its last button. Then that press is the next question. */
export function nextOf(tool: string, result: unknown): Next | undefined {
  const d = (result ?? {}) as { stopped_before?: string; in?: string };
  return tool === 'computer_do' && d.stopped_before ? { tool: 'computer_press', args: {}, confirm: `Press “${d.stopped_before}” in “${(d.in ?? '').slice(0, 60)}”` } : undefined;
}
/** `told` = more than "done", so it is worth saying out loud. */
export function afterYes(tool: string, label: string, r: Did, ar: boolean): { ok: boolean; told: boolean; text: string; next?: Next } {
  if (!r.ok) return { ok: false, told: true, text: `${label}: ${r.error}` };
  const d = (r.data ?? {}) as { done?: boolean; said?: string; why?: string; stopped_before?: string; in?: string; pressed?: string };
  if (tool === 'computer_press' && d.pressed) return { ok: true, told: true, text: ar ? `دوست «${d.pressed}».` : `Pressed “${d.pressed}”.` };
  if (tool !== 'computer_do') return { ok: true, told: false, text: `${label}: done.` };
  if (d.stopped_before) return { ok: true, told: true, text: ar ? `كل حاجة جاهزة، وفاضل أدوس «${d.stopped_before}». أدوس؟` : `Everything is ready. Only “${d.stopped_before}” is left. Shall I press it?`, next: nextOf(tool, d) };
  if (d.done === false) return { ok: false, told: true, text: ar ? WHY.find(([is]) => is.test(d.why ?? ''))?.[1] ?? `وقفت: ${d.why}` : `I stopped: ${d.why}` };
  return { ok: true, told: true, text: d.said || (ar ? 'تم.' : 'Done.') };
}
