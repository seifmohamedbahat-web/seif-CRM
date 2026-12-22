import { appUrl, env } from './env';

/** True when the CRM runs on the owner's own computer (npm run local). Claude Code and computer control exist only here. */
export const isLocal = () => !process.env.VERCEL && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(appUrl()).hostname);

/** The address clients can open. On your own computer that is PUBLIC_URL (the CRM on Vercel with the same database); online it is APP_URL. */
export const publicUrl = () => ((isLocal() && env('PUBLIC_URL')) || appUrl()).replace(/\/$/, '');
/** Another website answers too, for example a portfolio, but every demo and unsubscribe link there is a 404. */
export async function checkCrmAddress(url: string) {
  const card = await fetch(`${url.replace(/\/$/, '')}/oauth-client.json`, { signal: AbortSignal.timeout(10_000) }).then((r) => r.json()).catch(() => null) as { client_name?: string } | null;
  if (card?.client_name !== 'Seifo CRM') throw new Error(`${new URL(url).hostname} is another website, so demo and unsubscribe links would not open there. Paste the address where this CRM itself is online`);
}
export const linksArePublic = () => !/^(localhost|127\.0\.0\.1|\[::1\])$|\.localhost$/.test(new URL(publicUrl()).hostname);
/** Drafts written before the public address was set still point at this computer. */
export const withPublicLinks = (text: string) => text.replaceAll(`${appUrl()}/demo/`, `${publicUrl()}/demo/`);
