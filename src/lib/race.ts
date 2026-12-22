/** Asks one after the other, but does not wait for a slow one: after `gap` ms, or as soon as one fails, the next is asked as well. The first answer counts.
 *  On a line that loses pieces one request takes five seconds while the next takes half of one, so this is what makes Seifo quick at home. */
export function firstAnswer<T>(ask: (() => Promise<T>)[], gap: number): Promise<T> {
  return new Promise((ok, no) => {
    let i = 0, left = ask.length, first: unknown, over = false, timer: ReturnType<typeof setTimeout> | undefined;
    const next = () => {
      clearTimeout(timer);
      if (over || i >= ask.length) return;
      const go = ask[i++];
      if (i < ask.length) timer = setTimeout(next, gap);
      go().then((v) => { over = true; clearTimeout(timer); ok(v); }, (e) => { first ??= e; if (!--left) no(first); else next(); });
    };
    next();
  });
}
