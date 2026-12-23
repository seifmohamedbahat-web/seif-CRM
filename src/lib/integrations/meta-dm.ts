// Instagram messages through Meta's own API, from the Instagram account that is connected in Settings → Connectors.
// Meta's rule: a message can only answer a person who wrote first (within 24 hours), or answer a comment on one of your posts (within 7 days).
// Writing first to a stranger is not possible through the API: for that, Seifo uses the owner's own Instagram in his own browser.
import { jfetch } from './http';
import { creds, G } from './meta';

const DAY = 24 * 3600_000;
export type IgThread = { id: string; userId: string; username: string; last: string; lastFromMe: boolean; at: string; open: boolean; opensUntil: string | null };
export type IgComment = { id: string; text: string; username: string; at: string; post: string | null; open: boolean };

async function need() {
  const c = await creds();
  if (!c?.pageId || !c.igUserId) throw new Error('Instagram is not connected (Settings → Connectors → Meta).');
  return c;
}
const handle = (s: string) => s.trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/[/?#].*$/, '').toLowerCase();
export const sameHandle = (a: string, b: string) => !!a && !!b && handle(a) === handle(b);

/** The latest Instagram conversations. `open` is true while the last message of the other person is less than 24 hours old: only then can the API answer. */
export async function igInbox(limit = 25): Promise<IgThread[]> {
  const c = await need();
  type Conv = { id: string; updated_time: string; participants?: { data: { id: string; username?: string; name?: string }[] }; messages?: { data: { message?: string; from?: { id: string }; created_time: string }[] } };
  // Meta answers "reduce the amount of data" when one request asks for 50 conversations with their messages, so the inbox is read in pages of 20 that Meta itself links together.
  const rows: Conv[] = [];
  let next: string | null = `${G}/${c.pageId}/conversations?platform=instagram&limit=${Math.min(20, limit)}&fields=updated_time,participants,messages.limit(6){message,from,created_time}&access_token=${c.token}`;
  for (let page = 0; next && rows.length < limit && page < 5; page++) {
    const j: { data: Conv[]; paging?: { next?: string } } = await jfetch(next);
    rows.push(...j.data);
    next = j.data.length ? j.paging?.next ?? null : null;
  }
  return rows.slice(0, limit).map((t) => {
    const other = t.participants?.data.find((p) => p.id !== c.igUserId) ?? t.participants?.data[0], msgs = t.messages?.data ?? [];
    const lastIn = msgs.find((m) => m.from?.id && m.from.id !== c.igUserId), first = msgs[0];
    const until = lastIn ? new Date(new Date(lastIn.created_time).getTime() + DAY) : null;
    return { id: t.id, userId: other?.id ?? '', username: other?.username ?? other?.name ?? '', last: (first?.message ?? '').slice(0, 300), lastFromMe: first?.from?.id === c.igUserId, at: first?.created_time ?? t.updated_time, open: !!until && until.getTime() > Date.now(), opensUntil: until && until.getTime() > Date.now() ? until.toISOString() : null };
  });
}

/** Comments on the latest posts that are still within the 7 days in which they can be answered privately. */
export async function igComments(posts = 8): Promise<IgComment[]> {
  const c = await need();
  const mine = (c.igUsername ?? (await jfetch<{ username?: string }>(`${G}/${c.igUserId}?fields=username&access_token=${c.token}`).catch(() => ({ username: '' }))).username ?? '').toLowerCase();
  const j = await jfetch<{ data: { id: string; permalink?: string; comments?: { data: { id: string; text: string; username?: string; timestamp: string }[] } }[] }>(`${G}/${c.igUserId}/media?limit=${posts}&fields=permalink,comments.limit(15){id,text,username,timestamp}&access_token=${c.token}`);
  return j.data.flatMap((m) => (m.comments?.data ?? []).map((x) => ({ id: x.id, text: x.text.slice(0, 300), username: x.username ?? '', at: x.timestamp, post: m.permalink ?? null, open: Date.now() - new Date(x.timestamp).getTime() < 7 * DAY })))
    .filter((x) => !mine || x.username.toLowerCase() !== mine).sort((a, b) => b.at.localeCompare(a.at));
}

/** Sends one message. Either to a person with an open thread, or as a private answer to one of his comments. */
export async function igSend(to: { userId?: string; commentId?: string }, text: string) {
  const c = await need();
  const body = text.trim();
  if (!body) throw new Error('The message is empty');
  if (Buffer.byteLength(body) > 1000) throw new Error('Instagram takes at most 1000 bytes in one message: shorten it');
  if (!to.userId && !to.commentId) throw new Error('Who gets the message?');
  const r = await jfetch<{ message_id?: string; recipient_id?: string }>(`${G}/${c.pageId}/messages?access_token=${c.token}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(to.commentId ? { recipient: { comment_id: to.commentId }, message: { text: body } } : { recipient: { id: to.userId }, message: { text: body }, messaging_type: 'RESPONSE' }),
  });
  return { sent: true, id: r.message_id ?? null };
}

/** For a lead: his open thread, if the person ever wrote first and the 24 hours are not over. */
export async function openThreadFor(username: string): Promise<IgThread | null> {
  return (await igInbox(50)).find((t) => t.open && sameHandle(t.username, username)) ?? null;
}
