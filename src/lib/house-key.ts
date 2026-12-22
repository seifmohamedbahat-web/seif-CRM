// The laptop is the admin. The desktop icon gives its window a key that works once, and with it the CRM opens as the owner, without a login page.
// The key is a file next to the CRM: whoever can read it can read the keys of the CRM as well, so it opens nothing new.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { safeEqual } from './crypto';

export const KEY_FILE = () => join(process.cwd(), '.data', 'open-key');
/** The window can be there before the CRM is: after an update it waits about two minutes. */
const GOOD_FOR = 20 * 60_000;

export function newKey(): string {
  const key = randomBytes(32).toString('base64url');
  mkdirSync(join(process.cwd(), '.data'), { recursive: true });
  writeFileSync(KEY_FILE(), key, { mode: 0o600 });
  return key;
}
export function takeKey(given: unknown): boolean {
  if (typeof given !== 'string') return false;
  try {
    const fresh = Date.now() - statSync(KEY_FILE()).mtimeMs < GOOD_FOR, right = safeEqual(readFileSync(KEY_FILE(), 'utf8'), given);
    if (right || !fresh) rmSync(KEY_FILE());
    return right && fresh;
  } catch { return false; } // there is no key
}
