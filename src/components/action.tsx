'use client';
import { useTransition } from 'react';
import { Loader2 } from 'lucide-react';
import { useToast } from './toast';
import { cn } from '@/lib/util';
import { useRouter } from 'next/navigation';
import type { R } from '@/actions/safe';

/** Button that runs a server action, shows a spinner, toasts the outcome and refreshes data. */
export function ActionButton({ run, children, className = 'btn-ghost btn-sm', confirm, onDone, title }: {
  run: () => Promise<R<unknown>>; children: React.ReactNode; className?: string; confirm?: string; onDone?: (r: R<unknown>) => void; title?: string;
}) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <button
      type="button" title={title} className={className} disabled={pending}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        start(async () => {
          const r = await run();
          if (r.ok) toast(r.message ?? 'Done'); else toast(r.error, false);
          onDone?.(r);
          router.refresh();
        });
      }}
    >
      {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  );
}

/** <form> wrapper for server actions that return R. */
export function ActionForm({ action, children, className, resetOnSuccess = true, onDone }: {
  action: (fd: FormData) => Promise<R<unknown>>; children: React.ReactNode; className?: string; resetOnSuccess?: boolean; onDone?: (r: R<unknown>) => void;
}) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        start(async () => {
          const r = await action(fd);
          if (r.ok) { toast(r.message ?? 'Saved'); if (resetOnSuccess) form.reset(); } else toast(r.error, false);
          onDone?.(r);
          router.refresh();
        });
      }}
    >
      <fieldset disabled={pending} className={cn('min-w-0', className)}>{children}</fieldset>
    </form>
  );
}
