// Pure: what counts as calling Seifo, as a yes, and as goodbye. Speech recognition writes names in many ways, so all of them are here.
const NAME = String.raw`seifo|seyfo|saifo|sayfo|sefo|seefo|safo|psy ?fo|say ?fo|سيفو|سيفوه|سيفه|سايفو|صيفو|زيفو|سي فو`;
/** "Seif" is also the owner's own name, so it counts only right after "hey". «يا سيف» is how people call him, so it never counts. */
const SEIF = String.raw`seif|saif|sayf|seyf|sief|sife|safe|save|scythe|scif|سيف|صيف|سايف|ساييف|زيف`;
const HEY = String.raw`hey|hay|hi|high|hello|ok|okay|هاي|هي|هيي|هيه|هاى|هى|ههي|اوكي|أوكي|الو|ألو`;
const CALL = String.raw`${HEY}|yo|ya|يا`;
const S = String.raw`[\s,.!?،؟]+`, END = String.raw`(?=$|[\s,.!?،؟])`, START = String.raw`(?:^|[\s,.!?،؟])`;
const RE = new RegExp(String.raw`${START}(?:(?:(?:${CALL})[\s,،]+)?(?:${NAME})|(?:${HEY})${S}(?:${SEIF})|(?:هاي|هي|هاى|هى)(?:سيف|صيف))${END}[\s,.!?،؟]*`, 'iu');

/** null = not called. Otherwise what was said after the name ('' when only the name was said). */
export function heardWake(text: string): string | null {
  const m = RE.exec(text);
  return m ? text.slice(m.index + m[0].length).trim() : null;
}

// "Hey Seif, wake up" / «هي سيف ويك اب» / «اصحى يا سيف»: reads the news.
const ANY = String.raw`${NAME}|${SEIF}|steve`;
const UP = String.raw`wake ?up|waked up|ويك ?[اأآ]ب|ويك ?ا ?ب|وي ?ك ?اب|وايك ?[اأ]ب|ويكب|اصح[ىي]|إصح[ىي]|صح[ىي] النوم`;
const NEWS = new RegExp(String.raw`${START}(?:(?:${ANY})${S}(?:${UP})|(?:hey|هاي|هي|هاى)${S}(?:\S+${S})?(?:${UP})|(?:${UP})${S}(?:يا${S})?(?:${ANY}))${END}`, 'iu');
export const heardWakeUp = (text: string) => NEWS.test(text);

/** Asking for the news in a normal sentence. */
export const asksNews = (text: string) => text.length < 60 && /(what'?s|what is|tell me|give me).{0,12}\bnews\b|what'?s new|(ايه|إيه|اي|قول ?ل?ي|هات).{0,10}(ال)?[اأ]خبار|[اأ]خبار (النهارده|ايه|إيه)|(ايه|إيه) الجديد/iu.test(text);

// The whole sentence has to be a yes. "Yes, but change the price" is a new wish, not a yes.
const only = (words: string) => new RegExp(String.raw`^[\s,.!?،؟]*(?:(?:${words})[\s,.!?،؟]*){1,4}$`, 'iu');
const YES = only(String.raw`[اأإآ]يو[هة]|[اآأ]ه|نعم|تمام|ماشي|موافق|اكيد|أكيد|اعملها|اعمله|ابعتها|ابعته|نفذ|اتفضل|يلا|yes|yeah|yep|yup|ok|okay|sure|confirm|do it|go ahead|please`);
const NO = only(String.raw`ل[اأآ]|لاء|بلاش|[إا]لغاء|[إا]لغي|كنسل|شكر[اًا]+|no|nope|cancel|stop|don'?t|thanks|thank you`);
const BYE = only(String.raw`خلاص|شكر[اًا]+|يا ?سيفو|يا ?سيف|متشكر|تسلم|بس كده|كفاية|مع السلامة|سلام|باي|bye|goodbye|thanks|thank you|that'?s all|stop|seifo|seif`);
export const saidYes = (t: string) => YES.test(t);
export const saidNo = (t: string) => !saidYes(t) && NO.test(t);
export const isBye = (t: string) => BYE.test(t);
