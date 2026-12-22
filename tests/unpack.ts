import { gunzipSync } from 'node:zlib';
/** What a request says, also when the CRM packed it for the way to Google. For the pretend servers of the tests. */
export function bodyOf(init: RequestInit = {}): string {
  if (init.body == null) return '';
  return new Headers(init.headers).get('content-encoding') === 'gzip' ? gunzipSync(init.body as Buffer).toString() : String(init.body);
}
