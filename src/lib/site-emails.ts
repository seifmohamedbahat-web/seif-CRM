// The email addresses a business shows on its own website. Free, and needs no account.
// The website comes from outside, so it may never lead into the home network or to this computer.
import dns from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { extractEmails } from './util';

const inside = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) inside.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 127], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) inside.addSubnet(net, bits, 'ipv6');

/** One page. Every address on the way is checked, also the ones it is sent on to. */
export async function open(address: string, hops = 3): Promise<{ url: URL; html: string }> {
  const url = new URL(address), host = url.hostname.replace(/^\[|\]$/g, '');
  const ips = !/^https?:$/.test(url.protocol) || url.port || url.username ? [] : isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((x) => x.address);
  if (!ips.length || ips.some((ip) => inside.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4'))) throw new Error('That is not a public website, or it does not exist');
  const r = await fetch(url.href, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { accept: 'text/html', 'user-agent': 'SeifoCRM/1.0' } });
  const next = r.status >= 300 && r.status < 400 && r.headers.get('location');
  if (next && hops) return open(new URL(next, url).href, hops - 1);
  if (!r.ok) throw new Error(`The website answered with an error (${r.status})`);
  let html = '';
  const text = new TextDecoder();
  if (r.body && /html|text\/plain/.test(r.headers.get('content-type') ?? '')) for await (const part of r.body as unknown as AsyncIterable<Uint8Array>) { html += text.decode(part, { stream: true }); if (html.length > 2e6) break; }
  return { url, html };
}

const CONTACT = /contact|about|reach|support|اتصل|تواصل|كلمنا|من نحن|عنا|فروعنا/i;
const MAILBOX = /^(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|aol|proton|protonmail)\.[a-z.]+$/;
const NOBODY = /^(no-?reply|do-?not-?reply|postmaster|abuse|webmaster|mailer-daemon|privacy|dpo|example|name|your|you|user|username|email)[@.+-]/;
const FILE = /\.(png|jpe?g|gif|svg|webp|avif|ico|css|m?js|woff2?|ttf|mp4|pdf)$/;
const siteOf = (u: URL) => u.hostname.toLowerCase().replace(/^(www|shop|store|en|ar|m|web)\./, '');

/** Only addresses of the business: its own domain, or a normal mailbox like Gmail. Not the agency in the footer. */
const own = (html: string, site: string) => extractEmails(html.replace(/%20|\\u00[0-9a-f]{2}/gi, ' ')).filter((e) => {
  const at = e.split('@')[1];
  return !FILE.test(e) && !NOBODY.test(e) && (at === site || at.endsWith(`.${site}`) || MAILBOX.test(at));
});
/** False only when the domain says it takes no mail. A slow answer is not a no. */
const takesMail = (domain: string) => MAILBOX.test(domain) ? true : dns.resolveMx(domain).then((r) => r.length > 0, (e) => !['ENODATA', 'ENOTFOUND'].includes(e?.code));

/** Up to three addresses, the ones on its own domain first. Reads the first page, then its contact and about pages. */
export async function siteEmails(website: string): Promise<string[]> {
  const home = await open(website), site = siteOf(home.url);
  let found = own(home.html, site);
  if (!found.length) {
    const pages = new Set<string>();
    for (const [, href, words] of home.html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      if (!CONTACT.test(href + words)) continue;
      try { const u = new URL(href, home.url); u.hash = ''; if (siteOf(u) === site && u.href !== home.url.href) pages.add(u.href); } catch { /* not a link */ }
    }
    for (const p of await Promise.allSettled([...pages].slice(0, 3).map((u) => open(u)))) if (p.status === 'fulfilled') found.push(...own(p.value.html, site));
  }
  found = [...new Set(found)].sort((a, b) => Number(MAILBOX.test(a.split('@')[1])) - Number(MAILBOX.test(b.split('@')[1]))).slice(0, 3);
  const ok = await Promise.all(found.map((e) => takesMail(e.split('@')[1])));
  return found.filter((_, i) => ok[i]);
}
