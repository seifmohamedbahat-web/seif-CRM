// "Hey Seifo" / «يا سيفو», including the ways speech recognition usually spells it.
const NAME = String.raw`seifo|seyfo|saifo|sayfo|sefo|seefo|safo|psy ?fo|say ?fo|سيفو|سيفوه|سيفه|سايفو|صيفو|زيفو|سي فو`;
const CALL = String.raw`hey|hi|hello|ok|okay|yo|ya|هاي|هي|هاى|يا|اوكي|أوكي|الو|ألو`;
const RE = new RegExp(String.raw`(?:^|[\s,.!?،؟])(?:(?:${CALL})[\s,،]+)?(?:${NAME})(?=$|[\s,.!?،؟])[\s,.!?،؟]*`, 'iu');

/** null = not called. Otherwise what was said after the name ('' when only the name was said). */
export function heardWake(text: string): string | null {
  const m = RE.exec(text);
  return m ? text.slice(m.index + m[0].length).trim() : null;
}

// "Hey Seif, wake up" / «هي سيف ويك اب» / «اصحى يا سيف»: reads the news. "Seif" alone is too common to wake on, so it counts only next to "wake up".
const SEIF = String.raw`${NAME}|seif|saif|sayf|seyf|safe|save|steve|سيف|صيف|سايف|ساييف`;
const UP = String.raw`wake ?up|waked up|ويك ?[اأآ]ب|ويك ?ا ?ب|وي ?ك ?اب|وايك ?[اأ]ب|ويكب|اصح[ىي]|إصح[ىي]|صح[ىي] النوم`;
const S = String.raw`[\s,.!?،؟]+`;
const NEWS = new RegExp(String.raw`(?:^|[\s,.!?،؟])(?:(?:${SEIF})${S}(?:${UP})|(?:hey|هاي|هي|هاى)${S}(?:\S+${S})?(?:${UP})|(?:${UP})${S}(?:يا${S})?(?:${SEIF}))(?=$|[\s,.!?،؟])`, 'iu');
export const heardWakeUp = (text: string) => NEWS.test(text);

/** Asking for the news in a normal sentence. */
export const asksNews = (text: string) => text.length < 60 && /(what'?s|what is|tell me|give me).{0,12}\bnews\b|what'?s new|(ايه|إيه|اي|قول ?ل?ي|هات).{0,10}(ال)?[اأ]خبار|[اأ]خبار (النهارده|ايه|إيه)|(ايه|إيه) الجديد/iu.test(text);
