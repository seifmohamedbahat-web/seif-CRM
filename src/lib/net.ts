// The line from the laptop loses packets, so a connection sometimes does not open the first time. Then it is tried again instead of saying "fetch failed".
const NEVER_LEFT = /^(UND_ERR_CONNECT_TIMEOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|ETIMEDOUT)$/, MAYBE_ARRIVED = /^(ECONNRESET|UND_ERR_SOCKET|EPIPE)$/;
const codeOf = (e: unknown): string => { const c = (e as { cause?: { code?: string; errors?: { code?: string }[] } })?.cause; return c?.code ?? c?.errors?.[0]?.code ?? ''; };

export function steady(real: typeof fetch, pause = 400): typeof fetch {
  return async (input, init) => {
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase(), once = typeof ReadableStream !== 'undefined' && init?.body instanceof ReadableStream || (input instanceof Request && !!input.body);
    for (let i = 0; ; i++) try { return await real(input, init); } catch (e) {
      const code = codeOf(e), again = NEVER_LEFT.test(code) || (method === 'GET' && MAYBE_ARRIVED.test(code)); if (!code || (!NEVER_LEFT.test(code) && !MAYBE_ARRIVED.test(code))) throw e;
      if (!again || once || i >= 2 || init?.signal?.aborted) { const u = String(input instanceof Request ? input.url : input); throw Object.assign(new TypeError(`${URL.canParse(u) ? new URL(u).hostname : 'The service'} did not answer. Check the internet and try again`), { cause: (e as Error).cause }); }
      await new Promise((r) => setTimeout(r, pause * (i + 1)));
    }
  };
}

/** The same for the database: a question that never reached it is asked again. */
export async function patient<T>(ask: () => PromiseLike<T>, times = 3, pause = 500): Promise<T> {
  for (let i = 1; ; i++) try { return await ask(); } catch (e) { if (i >= times || !/^(CONNECT_TIMEOUT|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH)$/.test(String((e as { code?: string })?.code))) throw e; await new Promise((r) => setTimeout(r, pause * i)); }
}
