import { redirect } from 'next/navigation';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from '@/lib/db';
import { setupAction } from '@/actions/auth';
import { AuthShell } from '@/components/auth-shell';
import { AuthForm } from '@/components/auth-form';
import { env } from '@/lib/env';

export const metadata = { title: 'First-time setup' };
export const dynamic = 'force-dynamic';

async function ensureSchema() {
  const exists = await sql`select to_regclass('public.users') as t`;
  if (!exists[0].t) await sql.unsafe(readFileSync(join(process.cwd(), 'db/schema.sql'), 'utf8'));
}

export default async function SetupPage() {
  let error = '';
  try {
    await ensureSchema();
    const [{ n }] = await sql`select count(*)::int n from users`;
    if (n > 0) redirect('/login');
  } catch (e) {
    if (e instanceof Error && (e as { digest?: string }).digest?.startsWith('NEXT_REDIRECT')) throw e;
    error = e instanceof Error ? e.message : String(e);
  }
  return (
    <AuthShell eyebrow="First run" title="Create your" accent="owner account." sub="This page disappears as soon as the first account exists.">
      {error ? (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">Could not reach the database: {error}<br /><span className="text-red-200/60">Check DATABASE_URL in your Vercel environment variables.</span></p>
      ) : (
        <AuthForm action={setupAction} submit="Create account"
          fields={[
            ...(env('SETUP_TOKEN') ? [{ name: 'token', label: 'Setup token', type: 'password' }] : []),
            { name: 'name', label: 'Your name', placeholder: 'Seif Mohamed', autoComplete: 'name' },
            { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' },
            { name: 'password', label: 'Password (10+ characters)', type: 'password', autoComplete: 'new-password' },
          ]} />
      )}
    </AuthShell>
  );
}
