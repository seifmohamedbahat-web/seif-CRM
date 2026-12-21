import { sql } from '@/lib/db';
import { acceptInviteAction } from '@/actions/auth';
import { AuthShell } from '@/components/auth-shell';
import { AuthForm } from '@/components/auth-form';

export const metadata = { title: 'Accept invite' };
export const dynamic = 'force-dynamic';

export default async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [u] = await sql`select email, role from users where invite_token = ${token} and status = 'invited' and invite_expires > now()`;
  if (!u) return <AuthShell eyebrow="Invite" title="This invite is" accent="not valid."><p className="text-sm text-muted">It may have expired or been used. Ask the owner for a new link.</p></AuthShell>;
  return (
    <AuthShell eyebrow="You're invited" title="Join the" accent="team." sub={`${u.email} · role: ${String(u.role).replace('_', ' ')}`}>
      <AuthForm action={acceptInviteAction} submit="Create my account" hidden={{ token }}
        fields={[{ name: 'name', label: 'Your name', autoComplete: 'name' }, { name: 'password', label: 'Choose a password (10+ characters)', type: 'password', autoComplete: 'new-password' }]} />
    </AuthShell>
  );
}
