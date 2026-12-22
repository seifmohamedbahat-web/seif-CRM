import { Globe, Smartphone, Webhook } from 'lucide-react';
import { LOGOS } from '@/lib/logos';
import { cn } from '@/lib/util';

const PLAIN = { globe: Globe, webhook: Webhook, phone: Smartphone };
/** The logo of a connector on a small tile. It says nothing to a screen reader, because the name is always next to it. */
export function Brand({ id, small }: { id: string; small?: boolean }) {
  const logo = LOGOS[id] ?? 'globe', Icon = PLAIN[logo as keyof typeof PLAIN];
  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center rounded-lg border border-line bg-raised', small ? 'h-7 w-7' : 'h-10 w-10')}>
      {Icon ? <Icon className={cn('text-brand-500', small ? 'h-4 w-4' : 'h-5 w-5')} /> : <img src={`/logos/${logo}`} alt="" className={cn('object-contain', small ? 'h-4 w-4' : 'h-6 w-6')} />}
    </span>
  );
}
