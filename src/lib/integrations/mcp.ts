// A small MCP client: runs one tool of a service's own server (streamable HTTP) and gives its answer back as data.
// Apollo and Metricool accept their sign-in only there, not on their normal API.
const VERSION = '2025-06-18';
type Reply = { id?: number; error?: { message: string }; result?: { protocolVersion?: string; content?: { type: string; text?: string }[]; structuredContent?: unknown; isError?: boolean; tools?: { name: string; inputSchema?: { properties?: Inputs } }[] } };
/** What a tool says it accepts. */
type Inputs = Record<string, { type?: string }>;

/** The message with this id. A server may answer as JSON, or as a stream that it leaves open afterwards. */
async function answer(r: Response, id: number): Promise<Reply> {
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}: ${(await r.text()).replace(/\s+/g, ' ').slice(0, 300)}`);
  if (!/event-stream/.test(r.headers.get('content-type') ?? '')) return JSON.parse(await r.text()) as Reply;
  const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  for (let buf = ''; ;) {
    const { value = '', done } = await reader.read();
    const events = (buf + value).split(/\r?\n\r?\n/);
    buf = done ? '' : events.pop()!;
    for (const e of events) {
      const data = e.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('\n').trim();
      const m = data ? (JSON.parse(data) as Reply) : null;
      if (m?.id === id) { void reader.cancel().catch(() => {}); return m; }
    }
    if (done) throw new Error('The service closed the connection without an answer');
  }
}

/** `args` may be a function: it gets what the tool says it accepts, for a server that does not write its inputs down anywhere. */
export async function callTool<T>(url: string, token: string, wanted: string | RegExp[], args: Record<string, unknown> | ((accepts: Inputs) => Record<string, unknown>) = {}, timeoutMs = 60_000): Promise<T> {
  const signal = AbortSignal.timeout(timeoutMs);
  let session = '', version = VERSION;
  const post = (body: object) => fetch(url, {
    method: 'POST', signal, body: JSON.stringify({ jsonrpc: '2.0', ...body }),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': version, ...(session ? { 'mcp-session-id': session } : {}) },
  });
  const hello = await post({ id: 1, method: 'initialize', params: { protocolVersion: VERSION, capabilities: {}, clientInfo: { name: 'Seifo CRM', version: '1' } } });
  const init = await answer(hello, 1);
  if (init.error) throw new Error(init.error.message);
  session = hello.headers.get('mcp-session-id') ?? '';
  version = init.result?.protocolVersion ?? VERSION;
  await post({ method: 'notifications/initialized' }).then((r) => r.body?.cancel());
  let name = typeof wanted === 'string' ? wanted : '';
  if (typeof args === 'function' || !name) {
    const tools = (await answer(await post({ id: 3, method: 'tools/list' }), 3)).result?.tools ?? [];
    if (!name) { for (const re of wanted as RegExp[]) { name = tools.find((t) => re.test(t.name))?.name ?? ''; if (name) break; } if (!name) throw new Error(`This service has no tool that finds emails (it has: ${tools.map((t) => t.name).join(', ') || 'none'})`); }
    if (typeof args === 'function') args = args(tools.find((t) => t.name === name)?.inputSchema?.properties ?? {});
  }
  const { error, result } = await answer(await post({ id: 2, method: 'tools/call', params: { name, arguments: args } }), 2);
  if (error) throw new Error(error.message);
  const text = (result?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '');
  if (result?.isError) throw new Error(text.join('\n').slice(0, 400) || `${name} failed`);
  if (result?.structuredContent) return result.structuredContent as T;
  // Some servers add a second text block with advice for chat assistants, so the data is the first block that is JSON.
  for (const t of text) { try { return JSON.parse(t) as T; } catch { /* prose */ } }
  return text.join('\n') as T;
}
