// Chrome can listen for the name on the computer itself: quicker, and no sound leaves the computer. It needs a small English pack, which it loads once by itself.
type Pack = { langs: string[]; processLocally: true };
export type CanListen = { available?(o: Pack): Promise<string>; install?(o: Pack): Promise<boolean> };
const PACK: Pack = { langs: ['en-US'], processLocally: true };
const loading = new WeakMap<object, Promise<void>>();
let tell = () => {};

/** The words Chrome should expect, and how strongly. With 8 its own ear wrote "hey Seif" again and again in a quiet room, and Seifo answered nobody. Up to 6 it never did, and with 4 it still heard every call (measured with Chrome 159). */
export const EXPECT = { words: ['hey Seif', 'hey Seifo', 'Seifo', 'ya Seif'], boost: 4 };

/** Being called again and again while nobody talks is a mistake, or a television. After four of those it says until when to rest, and that is short: whoever calls in earnest must not wait. */
export function patience(most = 4, restMs = 60_000) {
  let empty = 0;
  return (talked: boolean, now = Date.now()) => { empty = talked ? 0 : empty + 1; if (empty < most) return 0; empty = 0; return now + restMs; };
}

/** True when the browser can do it right now. If it still has to load the pack and may do so, it starts that, and `onReady` is called when it is there. */
export async function ownEar(C: CanListen, mayLoad: boolean, onReady: () => void): Promise<boolean> {
  try {
    const state = await C.available?.({ ...PACK });
    if (state === 'available') return true;
    if (!mayLoad || !C.install || (state !== 'downloadable' && state !== 'downloading')) return false;
    tell = onReady;
    if (!loading.has(C)) loading.set(C, C.install({ ...PACK }).then((ok) => { if (ok) tell(); }, () => {})); // once per page: a pack that does not come is not asked for again and again
  } catch { /* this browser cannot */ }
  return false;
}
