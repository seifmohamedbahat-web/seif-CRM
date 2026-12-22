declare global {
  // eslint-disable-next-line no-var
  var __storedKeys: Record<string, string> | undefined;
  // eslint-disable-next-line no-var
  var __aiChoices: { chat?: string; writing?: string; fast?: string; code?: string; codeOnKey?: boolean } | undefined;
}
/** Keys pasted in Connections, decrypted into memory by loadStoredKeys(). Real env vars always win. */
export const storedKeys = () => (globalThis.__storedKeys ??= {});

/** The sign-ins of this computer the owner allowed in Connections. Refreshed by loadStoredKeys(). */
export const signins = () => ((globalThis as { __signins?: { github: boolean; vercel: boolean } }).__signins ??= { github: false, vercel: false });
/** Keys whose service is connected through its own sign-in page instead (integrations/signin.ts). Refreshed by loadStoredKeys(). */
export const signedIn = () => ((globalThis as { __signedIn?: Set<string> }).__signedIn ??= new Set());
export const vercelReady = () => has('VERCEL_TOKEN') || signins().vercel;

export const env = (k: string) => (process.env[k] ?? '').trim() || (storedKeys()[k] ?? '');
export const fromEnv = (k: string) => (process.env[k] ?? '').trim().length > 0;
/** The key is there, or its service was connected with a sign-in. */
export const has = (...keys: string[]) => keys.every((k) => env(k).length > 0 || signedIn().has(k));
/** On Vercel the address is known without setting anything. */
const vercelUrl = () => (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '');
export const appUrl = () => (env('APP_URL') || vercelUrl() || 'http://localhost:3000').replace(/\/$/, '');
export const isProd = () => process.env.NODE_ENV === 'production';
