'use client';
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { deviceAction } from '@/actions/auth';

/** After the right password on another phone or computer: the laptop decides, and this page goes on by itself. */
export function DeviceWait({ next }: { next: string }) {
  const [is, setIs] = useState<'waiting' | 'refused' | 'gone'>('waiting');
  useEffect(() => {
    if (is !== 'waiting') return;
    let on = true, t: ReturnType<typeof setTimeout>;
    const look = async () => {
      const r = await deviceAction().catch(() => 'waiting' as const); // a phone loses its connection now and then
      if (!on) return;
      if (r === 'ok') return location.assign(next);
      if (r !== 'waiting') return setIs(r);
      t = setTimeout(look, 3000);
    };
    t = setTimeout(look, 2000);
    return () => { on = false; clearTimeout(t); };
  }, [is, next]);
  if (is !== 'waiting') return (
    <div role="alert" className="space-y-4 text-sm leading-relaxed text-white/80">
      <p>{is === 'refused' ? 'Your laptop refused this device. You can change that on the laptop, in Team and roles.' : 'Nobody answered on the laptop. Log in again when it is open.'}</p>
      <button type="button" className="btn-ghost w-full" onClick={() => location.reload()}>Back to the login</button>
    </div>
  );
  return (
    <div role="status" className="space-y-3 text-sm leading-relaxed text-white/80">
      <p className="flex items-center gap-2.5 font-medium text-white"><Loader2 className="h-4 w-4 animate-spin" />Waiting for your laptop</p>
      <p>Open Seifo CRM on your laptop. It asks there whether this device may come in. Press Allow, and this page goes on by itself.</p>
    </div>
  );
}
