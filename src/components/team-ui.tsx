'use client';
import { useState } from 'react';
import { Copy, UserPlus } from 'lucide-react';
import { ActionButton, ActionForm } from './action';
import { Field } from './ui';
import { useToast } from './toast';
import { changeRoleAction, decideDeviceAction, declineUserAction, forgetDeviceAction, inviteAction, setUserStatusAction } from '@/actions/admin';
import { ROLE_LABEL, ROLE_OPENS, type Role } from '@/lib/rbac';

/** Adding a person starts with the role, because the role decides what they open. */
export function AddRole({ roles }: { roles: Role[] }) {
  const [role, setRole] = useState<Role>(roles[0]);
  const [link, setLink] = useState('');
  const toast = useToast();
  return (
    <div className="space-y-4 p-5">
      <ActionForm action={inviteAction} className="space-y-4" onDone={(r) => r.ok && setLink((r.data as { link: string }).link)}>
        <fieldset>
          <legend className="mb-2 text-xs text-white/60">Role</legend>
          <div className="space-y-1.5">
            {roles.map((r) => (
              <label key={r} className={`block cursor-pointer rounded-lg border px-3.5 py-2.5 ${role === r ? 'border-brand-500 bg-brand-500/10' : 'border-line hover:border-white/25'}`}>
                <span className="flex items-center gap-2.5 text-sm font-medium"><input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} />{ROLE_LABEL[r]}</span>
                {role === r && <span className="mt-1 block pl-6 text-xs leading-relaxed text-white/60">{ROLE_OPENS[r]}</span>}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Their email"><input name="email" type="email" required className="field" dir="ltr" /></Field>
        <button className="btn-primary w-full"><UserPlus className="h-4 w-4" />Add {ROLE_LABEL[role]}</button>
      </ActionForm>
      {link && <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3"><p className="mb-2 text-xs text-emerald-200">Send this link to them. They choose their own password with it. It works for 7 days.</p><code className="block break-all font-mono text-xs text-emerald-100" dir="ltr">{link}</code><button type="button" className="btn-ghost btn-sm mt-2" onClick={() => { navigator.clipboard?.writeText(link); toast('Link copied'); }}><Copy className="h-3.5 w-3.5" />Copy</button></div>}
    </div>
  );
}

export function RoleSelect({ id, role, roles }: { id: string; role: Role; roles: Role[] }) {
  const toast = useToast();
  const [v, setV] = useState(role);
  const change = async (n: Role) => { setV(n); const r = await changeRoleAction(id, n); if (!r.ok) setV(v); toast(r.ok ? `Now ${ROLE_LABEL[n]}` : r.error, r.ok); };
  return <select aria-label="Role" className="field !w-auto !py-1.5 text-xs" value={v} onChange={(e) => change(e.target.value as Role)}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>;
}

export function UserToggle({ id, status }: { id: string; status: string }) {
  if (status === 'invited') return null;
  if (status === 'pending') return <><ActionButton className="btn-primary btn-sm" run={() => setUserStatusAction(id, 'active')}>Approve</ActionButton><ActionButton className="btn-danger btn-sm" confirm="Remove this request?" run={() => declineUserAction(id)}>Decline</ActionButton></>;
  return status === 'disabled' ? <ActionButton run={() => setUserStatusAction(id, 'active')}>Enable</ActionButton> : <ActionButton className="btn-danger btn-sm" confirm="Disable this person? They are logged out immediately." run={() => setUserStatusAction(id, 'disabled')}>Disable</ActionButton>;
}

export function DeviceButtons({ id, status }: { id: string; status: 'waiting' | 'allowed' | 'refused' }) {
  return (
    <div className="flex gap-2">
      {status !== 'allowed' && <ActionButton className="btn-primary btn-sm" run={() => decideDeviceAction(id, true)}>Allow</ActionButton>}
      {status === 'waiting' && <ActionButton className="btn-danger btn-sm" run={() => decideDeviceAction(id, false)}>Refuse</ActionButton>}
      {status !== 'waiting' && <ActionButton className={status === 'allowed' ? 'btn-danger btn-sm' : 'btn-ghost btn-sm'} confirm={status === 'allowed' ? 'Remove this device? It is logged out immediately.' : undefined} run={() => forgetDeviceAction(id)}>Remove</ActionButton>}
    </div>
  );
}

/** On the laptop: the question comes up on whatever page is open. */
export function DeviceQuestion({ d, onDone }: { d: { id: string; name: string }; onDone: () => void }) {
  const answer = async (yes: boolean) => { const r = await decideDeviceAction(d.id, yes); if (r.ok) onDone(); return r; };
  return (
    <div role="alertdialog" aria-label={`${d.name} wants to open your CRM`} className="fixed left-1/2 top-5 z-[90] w-[min(92vw,440px)] -translate-x-1/2 rounded-xl border border-brand-500 bg-raised p-5 shadow-2xl">
      <p className="text-sm font-semibold">{d.name} wants to open your CRM as you</p>
      <p className="mt-1 text-sm text-white/70">Your password was typed there just now. Is it you?</p>
      <div className="mt-4 flex gap-2"><ActionButton className="btn-primary btn-sm" run={() => answer(true)}>Allow</ActionButton><ActionButton className="btn-danger btn-sm" run={() => answer(false)}>Refuse</ActionButton></div>
    </div>
  );
}
