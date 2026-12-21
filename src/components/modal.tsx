'use client';
import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

/** Native <dialog>: focus stays inside, Escape closes, focus returns to the button that opened it. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} onMouseDown={(e) => { if (e.target === ref.current) ref.current?.close(); }}
      className="m-auto w-[min(520px,calc(100vw-2rem))] rounded-xl border border-white/10 bg-[#0d0d0e] p-0 text-white backdrop:bg-black/70">
      <div className="p-6">
        <div className="mb-5 flex items-center justify-between"><h2 className="text-lg font-semibold">{title}</h2><button type="button" onClick={() => ref.current?.close()} className="rounded-lg p-1.5 text-white/50 hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button></div>
        {children}
      </div>
    </dialog>
  );
}
