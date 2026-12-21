import { redirect } from 'next/navigation';
import { sql } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { loginAction } from '@/actions/auth';
import { AuthShell } from '@/components/auth-shell';
import { AuthForm } from '@/components/auth-form';

export const metadata = { title: 'Log in' };
export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getUser()) redirect('/dashboard');
  const [{ n }] = await sql`select count(*)::int n from users`;
  if (n === 0) redirect('/setup');
  const { next } = await searchParams;
  return (
    <AuthShell eyebrow="Agency OS" title="Welcome back," accent="Seif." sub="Your leads, agents and sites in one place.">
      <AuthForm action={loginAction} submit="Log in" hidden={{ next: next ?? '/dashboard' }}
        fields={[{ name: 'email', label: 'Email', type: 'email', autoComplete: 'email', placeholder: 'you@domain.com' }, { name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' }]} />
    </AuthShell>
  );
}
