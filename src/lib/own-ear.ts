// Chrome can listen for the name on the computer itself: quicker, and no sound leaves the computer. It needs a small English pack, which it loads once by itself.
type Pack = { langs: string[]; processLocally: true };
export type CanListen = { available?(o: Pack): Promise<string>; install?(o: Pack): Promise<boolean> };
const PACK: Pack = { langs: ['en-US'], processLocally: true };
const loading = new WeakMap<object, Promise<void>>();
let tell = () => {};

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
