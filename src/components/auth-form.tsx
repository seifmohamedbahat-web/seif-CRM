'use client';
import { useActionState } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { DeviceWait } from './device-wait';
import { Field } from './ui';

type State = { error?: string; done?: string; /** The laptop has to let this device in. */ wait?: boolean; values?: Record<string, string> };
type A = (s: unknown, fd: FormData) => Promise<State>;

export function AuthForm({ action, fields, submit, hidden }: { action: A; fields: { name: string; label: string; type?: string; placeholder?: string; autoComplete?: string }[]; submit: string; hidden?: Record<string, string> }) {
  const [state, run, pending] = useActionState(action, {} as State);
  if (state?.wait) return <DeviceWait next={hidden?.next || '/dashboard'} />;
  if (state?.done) return <p role="status" className="text-sm leading-relaxed text-white/80">{state.done}</p>;
  return (
    <form action={run} className="space-y-4">
      {Object.entries(hidden ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {fields.map((f) => (
        <Field key={f.name} label={f.label}>
          <input className="field" name={f.name} type={f.type ?? 'text'} placeholder={f.placeholder} autoComplete={f.autoComplete} defaultValue={f.type === 'password' ? undefined : state?.values?.[f.name]} required={f.name !== 'token' && f.name !== 'name'} />
        </Field>
      ))}
      {state?.error && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-200">{state.error}</p>}
      <button className="btn-primary w-full !py-3" disabled={pending}>
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{submit}{!pending && <ArrowRight className="h-4 w-4" />}
      </button>
    </form>
  );
}
