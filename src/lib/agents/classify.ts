import { askJson } from '../llm';

export type ReplyClass = 'interested' | 'question' | 'not_now' | 'not_interested' | 'unsubscribe' | 'out_of_office';
export const CLASSES: ReplyClass[] = ['interested', 'question', 'not_now', 'not_interested', 'unsubscribe', 'out_of_office'];

const RULES: [ReplyClass, RegExp][] = [
  ['unsubscribe', /unsubscribe|remove me|stop (emailing|writing)|do not contact|لا ترسل|ما تبعت|شيلني|الغاء الاشتراك|إلغاء الاشتراك|بلاش تبعت/i],
  ['out_of_office', /out of office|auto.?reply|automatic reply|خارج المكتب|إجازة/i],
  ['not_interested', /not interested|no thanks|no thank you|لا شكرا|لا شكراً|مش مهتم|مش محتاج|مش عايز|غير مهتم/i],
  ['not_now', /not now|maybe later|next (month|year)|busy|later|بعدين|مش دلوقتي|وقت تاني|بعد (شهر|فترة)|مشغول/i],
  ['interested', /interested|sounds good|let'?s talk|call me|send (me )?(details|more)|price|how much|مهتم|تمام|عايز|ابعت|كام|السعر|بكام|اتصل|ميعاد|نتكلم|أيوه|ايوه|yes/i],
  ['question', /\?|؟|how|what|when|why|ازاي|إزاي|ايه|إيه|امتى|ليه/i],
];

export async function classifyReply(text: string): Promise<{ cls: ReplyClass; summary: string }> {
  const ai = await askJson<{ class: string; summary: string }>(
    `Classify a reply to a cold outreach email about a demo website. Return {"class": one of ${CLASSES.join('|')}, "summary": one short English sentence}.
"interested" = wants to talk/see more/asks price. "question" = asks something but undecided. "not_now" = maybe later. "unsubscribe" = asks to stop. Replies may be Arabic (Egyptian) or English.`,
    text.slice(0, 1500), 'fast');
  if (ai && CLASSES.includes(ai.class as ReplyClass)) return { cls: ai.class as ReplyClass, summary: ai.summary ?? '' };
  const hit = RULES.find(([, re]) => re.test(text));
  return { cls: hit?.[0] ?? 'question', summary: text.replace(/\s+/g, ' ').slice(0, 140) };
}
