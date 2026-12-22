/** What Seifo says when it is called. Each line is also a recording in the same voice as the conversation (public/voice), so it is heard at once and for free. The first one is for Seif himself. */
export const HELLO = { 'ar-EG': ['أيوه يا سيف، معاك.', 'سامعك، قول.', 'أيوه، محتاج إيه؟'], 'en-US': ['Yes Seif, I am here.', 'I am listening.', 'Yes, what do you need?'] };
export type Lang = keyof typeof HELLO;
/** The recordings of one voice, as text inside JSON: download managers such as IDM take every .mp3 away from the page and save it instead. */
export const helloFile = (voice: string) => `/voice/${voice}.json`;

/** Voices of Google that speak Arabic and English in the same sentence, with what they sound like. */
export const VOICES = { Charon: 'a man, calm', Puck: 'a man, cheerful', Orus: 'a man, firm', Fenrir: 'a man, lively', Enceladus: 'a man, soft', Kore: 'a woman, firm', Aoede: 'a woman, light', Leda: 'a woman, young' };
