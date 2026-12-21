// "Hey Seifo" / «يا سيفو», including the ways speech recognition usually spells it.
const NAME = String.raw`seifo|seyfo|saifo|sayfo|sefo|seefo|safo|psy ?fo|say ?fo|سيفو|سيفوه|سيفه|سايفو|صيفو|زيفو|سي فو`;
const CALL = String.raw`hey|hi|hello|ok|okay|yo|ya|هاي|هي|هاى|يا|اوكي|أوكي|الو|ألو`;
const RE = new RegExp(String.raw`(?:^|[\s,.!?،؟])(?:(?:${CALL})[\s,،]+)?(?:${NAME})(?=$|[\s,.!?،؟])[\s,.!?،؟]*`, 'iu');

/** null = not called. Otherwise what was said after the name ('' when only the name was said). */
export function heardWake(text: string): string | null {
  const m = RE.exec(text);
  return m ? text.slice(m.index + m[0].length).trim() : null;
}
