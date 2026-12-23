// Pure: what counts as calling Seifo, as a yes, and as goodbye. Speech recognition writes names in many ways, so all of them are here.
const NAME = String.raw`seifo|seyfo|saifo|sayfo|sefo|seefo|safo|psy ?fo|say ?fo|سيفو|سيفوه|سيفه|سايفو|صيفو|زيفو|سي فو`;
/** "Seif" is also the owner's own name, so it counts only right after "hey", or when it is called: «يا سيف», «ازيك يا سيف». The owner asked for that, so somebody else who calls him in the room wakes it too. */
const SEIF = String.raw`seif|saif|sayf|seyf|sief|sife|safe|save|scythe|scif|سيف|صيف|سايف|ساييف|زيف`;
const HEY = String.raw`hey|hay|hi|high|hello|ok|okay|هاي|هي|هيي|هيه|هاى|هى|ههي|اوكي|أوكي|الو|ألو`;
const CALL = String.raw`${HEY}|yo|ya|يا`;
/** «يا سيف» and «ازيك سيف», in Arabic and as an English ear writes them. "Save" does not count here: "yeah, save it" is something people say. */
const YA = String.raw`(?:يا|ya|yah|yeah|yea|yo|[اإ]زي+ك|[اإ]زاي+ك|[ai]zz?ayy?ak|is a yak)[\s,.!?،؟]+(?:seif|saif|sayf|seyf|sief|safe|scythe|scif|سيف|صيف|سايف|زيف)`;
const S = String.raw`[\s,.!?،؟]+`, END = String.raw`(?=$|[\s,.!?،؟])`, START = String.raw`(?:^|[\s,.!?،؟])`;
const RE = new RegExp(String.raw`${START}(?:(?:(?:${CALL})[\s,،]+)?(?:${NAME})|(?:${HEY})${S}(?:${SEIF})|${YA}|(?:هاي|هي|هاى|هى|يا)(?:سيف|صيف))${END}[\s,.!?،؟]*`, 'iu');

const CALLS = new RegExp(String.raw`${START}(?:${NAME}|(?:${HEY})${S}(?:${SEIF})|${YA})(?=$|[\s,.!?،؟])`, 'giu');
/** The ear inside Chrome can get stuck and write the name many times in a row out of nothing. Nobody calls three times in one breath. */
export const stuck = (text: string) => (text.match(CALLS)?.length ?? 0) > 2;

/** null = not called. Otherwise what was said after the name ('' when only the name was said). */
export function heardWake(text: string): string | null {
  if (stuck(text)) return null;
  const m = RE.exec(text);
  return m ? text.slice(m.index + m[0].length).trim() : null;
}

// "Hey Seif, wake up" / «هي سيف ويك اب» / «اصحى يا سيف»: reads the news.
const ANY = String.raw`${NAME}|${SEIF}|steve`;
const UP = String.raw`wake ?up|waked up|ويك ?[اأآ]ب|ويك ?ا ?ب|وي ?ك ?اب|وايك ?[اأ]ب|ويكب|اصح[ىي]|إصح[ىي]|صح[ىي] النوم`;
const NEWS = new RegExp(String.raw`${START}(?:(?:${ANY})${S}(?:${UP})|(?:hey|هاي|هي|هاى)${S}(?:\S+${S})?(?:${UP})|(?:${UP})${S}(?:يا${S})?(?:${ANY}))${END}`, 'iu');
export const heardWakeUp = (text: string) => !stuck(text) && NEWS.test(text);

/** Asking for the news in a normal sentence. */
export const asksNews = (text: string) => text.length < 60 && /(what'?s|what is|tell me|give me).{0,12}\bnews\b|what'?s new|(ايه|إيه|اي|قول ?ل?ي|هات).{0,10}(ال)?[اأ]خبار|[اأ]خبار (النهارده|ايه|إيه)|(ايه|إيه) الجديد/iu.test(text);

// The whole sentence has to be a yes. "Yes, but change the price" is a new wish, not a yes. So every word must be known: at least one that counts, the others only polite.
const SEP = String.raw`[\s,.!?،؟]`;
function only(core: string, more = POLITE) {
  const whole = new RegExp(String.raw`^${SEP}*(?:(?:${core}|${more})(?:${SEP}+|$)){1,8}$`, 'iu'), one = new RegExp(String.raw`(?:^|${SEP})(?:${core})(?=$|${SEP})`, 'iu');
  return (t: string) => whole.test(t) && one.test(t);
}
const POLITE = String.raw`يا ?(?:سيفو|سيف|باشا|عم|معلم|ريس|[أا]سطى|برنس|حبيبي)|سيفو|سيف|بقى|بقا|خلاص|كد[هة]|دلوقتي?|حالا|من فضلك|لو سمحت|هو|هي|د[هي]|قشط[هة]|صح|شكر[اًا]+|please|now|it|that|right|correct|seifo|seif|thanks|thank you`;
const AGREE = String.raw`ي+س|يب|[اأإآ]يو[هةا]|[اآأ]ه|نعم|تمام|ماشي|موافق|[اأ]كيد|طبع[اًا]+|حاضر|yes|yeah|yep|yup|ok|okay|sure|go ahead`;
/** «ابعتها», «احجزه», "send it": what somebody says instead of a yes. */
const DOING = String.raw`(?:[إا]عمل|[إا]بعت|[إا]حجز|[أا]نشر|سج+ل|نف+ذ|شغ+ل|[إا]فتح|[إا]مسح|[إا]حذف|[أا]كتب|وافق)(?:ه|ها|هم|هالي|هولي|لي|لي عليها)?|[إا]تفضل|يلا|confirm(?: it)?|do it|go|(?:book|send|publish|post|approve|delete|open|save|write) (?:it|them)`;
const REFUSE = String.raw`وق+ف|[اأ]قف|ل[اأآ]|لاء|بلاش|[إا]لغاء|[إا]لغي(?:ه|ها)?|كنسل|استن[ىي]|مش (?:عاي[زز]|دلوقتي?|لازم)(?:ه|ها)?|م?ا? ?ت(?:عمل|بعت|حجز|نشر|مسح)(?:ه|ها|هم)?و?ش(?: حاجة)?|no|nope|cancel(?: it)?|stop|don'?t(?: do it| send it)?|not now|never ?mind`;
const LEAVE = String.raw`خلاص|شكر[اًا]+|متشكر(?:ين)?|تسلم|بس كد[هة]|كفاي[هة]|مع السلام[هة]|سلام|باي|bye|goodbye|thanks|thank you|that'?s all|stop`;
const yes = only(`${AGREE}|${DOING}`), no = only(String.raw`${REFUSE}|شكر[اًا]+|thanks|thank you`), bye = only(LEAVE, String.raw`${POLITE}|ل[اأآ]|لاء|no|${AGREE}`), anyYes = new RegExp(String.raw`(?:^|${SEP})(?:${AGREE})(?=$|${SEP})`, 'iu');
/** A short "yes" or "yeah" is often written down as «يا», which nobody says alone in Arabic. */
export const saidYes = (t: string) => yes(t) || /^[\s,.!،]*يا[\s,.!،]*$/u.test(t);
export const saidNo = (t: string) => !yes(t) && no(t);

// "It is sent": true only after the CRM did it. A sentence about later, or with a "not" in it, does not claim anything.
const DONE = /(?:^|[\s,.!،])(?:تم(?:ت)? (?:ال)?(?:[إا]رسال|بعت|نشر|حجز|حذف|مسح|شراء|دفع|ضغط)|ات(?:بعت|حجز|نشر|مسح|حذف)(?:ت|وا|لهم?|لها)?(?=[\s,.!،]|$)|بعت(?:ها|ه|هم)?(?:ل(?:ه|ها|هم|ك))?(?=[\s,.!،]|$)|دوست(?=[\s,.!،]|$))|\b(?:sent|booked|published|posted|deleted|pressed)\b/iu;
const LATER = /لسه|مش |ما ?ات|لما |لو |بعد ما|قبل ما|أول ما|\b(?:not|nothing|no|never|will|be|once|when|after|before|if|until|to)\b|n't/iu;
export const claimsDone = (t: string) => t.split(/[.!?؟\n]+/).some((s) => DONE.test(s) && !LATER.test(s));
export const isBye = (t: string) => bye(t);
/** There is a yes in it, and something else too. */
export const unclearYes = (t: string) => anyYes.test(t) && !yes(t) && !bye(t);
