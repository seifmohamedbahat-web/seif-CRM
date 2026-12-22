'use client';
import { useRouter } from 'next/navigation';
import { ActionButton } from './action';
import { writeReportAction } from '@/actions/crm';

export function WriteReport({ kind, ghost, children }: { kind: 'weekly' | 'monthly'; ghost?: boolean; children: React.ReactNode }) {
  const router = useRouter();
  return <ActionButton className={ghost ? 'btn-ghost btn-sm' : 'btn-primary btn-sm'} run={() => writeReportAction(kind)} onDone={(r) => r.ok && router.refresh()}>{children}</ActionButton>;
}
