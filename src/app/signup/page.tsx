import Link from 'next/link';
import { redirect } from 'next/navigation';
import { sql } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { env } from '@/lib/env';
import { signupAction } from '@/actions/auth';
import { AuthShell } from '@/components/auth-shell';
import { AuthForm } from '@/components/auth-form';

export const metadata = { title: 'Create an account' };
export const dynamic = 'force-dynamic';

export default async function Signup() {
  if (!env('DATABASE_URL')) redirect('/setup');
  if (await getUser()) redirect('/dashboard');
  const [{ n }] = await sql`select count(*)::int n from users`;
  if (n === 0) redirect('/setup');
  return (
    <AuthShell title="Create an account" sub="The owner approves new accounts before they can open the CRM.">
      <AuthForm action={signupAction} submit="Create account"
        fields={[{ name: 'name', label: 'Your name', autoComplete: 'name' }, { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' }, { name: 'password', label: 'Password (10+ characters)', type: 'password', autoComplete: 'new-password' }]} />
      <p className="mt-5 text-center text-sm text-muted">Already have an account? <Link href="/login" className="text-brand-400 hover:underline">Log in</Link></p>
    </AuthShell>
  );
}
