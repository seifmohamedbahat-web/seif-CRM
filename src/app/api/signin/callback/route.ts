import { NextResponse, type NextRequest } from 'next/server';
import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { finish, SERVICES, type Memo } from '@/lib/integrations/signin';
import { decrypt, safeEqual } from '@/lib/crypto';
import { appUrl } from '@/lib/env';
import { logActivity, userActor } from '@/lib/activity';
import { errMsg } from '@/lib/util';

/** The service sends the owner back here after Allow or Cancel. */
export async function GET(req: NextRequest) {
  const u = await getUser(), q = req.nextUrl.searchParams;
  const go = (path: string) => { const r = NextResponse.redirect(appUrl() + path); r.cookies.delete({ name: 'signin', path: '/api/signin' }); return r; };
  const say = (what: string, text: string) => go(`/settings/connections?${what}=${encodeURIComponent(text)}`);
  if (!u || !can(u.role, 'team', 'full')) return go('/login');
  let memo: Memo;
  try { memo = JSON.parse(decrypt(req.cookies.get('signin')?.value ?? '')) as Memo; } catch { return say('error', 'This sign-in took too long. Press Sign in again.'); }
  if (memo.user !== u.id || !safeEqual(memo.state, q.get('state') ?? '')) return say('error', 'This sign-in does not belong to this window. Press Sign in again.');
  const name = SERVICES[memo.id].name;
  let problem = q.get('error') ? q.get('error_description') || q.get('error')! : '';
  if (!problem) try { await finish(memo, q.get('code') ?? ''); await logActivity(userActor(u), `connected ${name} by signing in`, 'integration'); } catch (e) { problem = errMsg(e); }
  const bad = problem ? [...memo.bad, memo.id] : memo.bad, [next, ...rest] = memo.then;
  if (next) return go(`/api/signin/${next}?then=${rest.join(',')}&bad=${bad.join(',')}`);
  if (problem) return say('error', `${name}: ${problem.slice(0, 300)}`);
  return bad.length ? say('error', `Not connected yet: ${bad.map((b) => SERVICES[b].name).join(', ')}`) : say('connected', name);
}
