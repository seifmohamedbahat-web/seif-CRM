import { sql } from '@/lib/db';
import { acceptInviteAction } from '@/actions/auth';
import { AuthShell } from '@/components/auth-shell';
import { AuthForm } from '@/components/auth-form';
import { ROLE_LABEL, ROLE_OPENS, type Role } from '@/lib/rbac';

export const metadata = { title: 'Accept invite' };
export const dynamic = 'force-dynamic';

export default async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [u] = await sql`select email, role from users where invite_token = ${token} and status = 'invited' and invite_expires > now()`;
  if (!u) return <AuthShell title="This invite is not valid"><p className="text-sm text-muted">It may have expired or been used. Ask the owner for a new link.</p></AuthShell>;
  return (
    <AuthShell title={`Join as ${ROLE_LABEL[u.role as Role]}`} sub={`${u.email}. ${ROLE_OPENS[u.role as Role]}`}>
      <AuthForm action={acceptInviteAction} submit="Create my account" hidden={{ token }}
        fields={[{ name: 'name', label: 'Your name', autoComplete: 'name' }, { name: 'password', label: 'Choose a password (10+ characters)', type: 'password', autoComplete: 'new-password' }]} />
    </AuthShell>
  );
}
