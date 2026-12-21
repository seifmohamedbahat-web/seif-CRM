export const env = (k: string) => (process.env[k] ?? '').trim();
export const has = (...keys: string[]) => keys.every((k) => env(k).length > 0);
export const appUrl = () => (env('APP_URL') || 'http://localhost:3000').replace(/\/$/, '');
export const isProd = () => process.env.NODE_ENV === 'production';
