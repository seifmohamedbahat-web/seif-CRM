'use client';
import { useRouter } from 'next/navigation';
import { ActionButton } from './action';
import { writeReportAction } from '@/actions/crm';

export function WriteReport({ kind, ghost, children }: { kind: 'weekly' | 'monthly'; ghost?: boolean; children: React.ReactNode }) {
  const router = useRouter();
  return <ActionButton className={ghost ? 'btn-ghost btn-sm' : 'btn-primary btn-sm'} run={() => writeReportAction(kind)} onDone={(r) => r.ok && router.refresh()}>{children}</ActionButton>;
}

/** One report, or all of them, as an Excel file or a PDF. */
export function ExportLinks({ kind, from, label }: { kind?: string; from?: string; label?: string }) {
  const q = kind && from ? `?kind=${kind}&from=${from}` : '';
  return (
    <span className="flex items-center gap-2">
      {label && <span className="text-xs text-white/60">{label}</span>}
      <a href={`/api/reports/export${q}`} download className="btn-ghost btn-sm">Excel</a>
      <a href={`/api/reports/print${q}`} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">PDF</a>
    </span>
  );
}
