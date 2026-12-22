import { gzipSync } from 'node:zlib';

/** A request with all of Seifo's tools in it is 25 KB, which takes a slow line at home one to three seconds to send. Google also takes it packed, and then it is 5 KB. */
export function packed(o: unknown): { body: string | Uint8Array<ArrayBuffer>; headers: Record<string, string> } {
  const text = JSON.stringify(o), type = { 'content-type': 'application/json' };
  return text.length < 4000 ? { body: text, headers: type } : { body: new Uint8Array(gzipSync(text)), headers: { ...type, 'content-encoding': 'gzip' } };
}
