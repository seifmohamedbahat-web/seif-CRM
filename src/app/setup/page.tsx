import { redirect } from 'next/navigation';
import { sql } from '@/lib/db';
import { applySchema } from '@/lib/apply-schema';
import { dbSchema } from '@/lib/db-schema';
import { setupAction } from '@/actions/auth';
import { AuthShell } from '@/components/auth-shell';
import { AuthForm } from '@/components/auth-form';
import { env } from '@/lib/env';

export const metadata = { title: 'First-time setup' };
export const dynamic = 'force-dynamic';

async function ensureSchema() {
  const url = env('DATABASE_URL');
  const [{ t }] = await sql`select to_regclass(${dbSchema(url) + '.users'}) as t`;
  if (!t) await applySchema(sql, url);
}

export default async function SetupPage() {
  if (!env('DATABASE_URL')) return (
    <AuthShell title="One step left" sub="This address is not connected to your data yet.">
      <p className="text-sm leading-relaxed text-white/80">On your computer, open a terminal in the CRM folder and run <code className="font-mono text-brand-400">npm run online</code>. When it says Online, reload this page and log in.</p>
    </AuthShell>
  );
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
    <AuthShell title="Create your owner account" sub="This page disappears as soon as the first account exists.">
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
