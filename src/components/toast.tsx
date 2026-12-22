'use client';
import { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';

type T = { id: number; text: string; ok: boolean };
const Ctx = createContext<(text: string, ok?: boolean) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<T[]>([]);
  const push = useCallback((text: string, ok = true) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, ok }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), ok ? 3500 : 7000);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-[calc(var(--tabs)+5rem)] left-1/2 z-[100] flex w-[min(92vw,420px)] -translate-x-1/2 flex-col gap-2 sm:bottom-6 sm:left-auto sm:right-24 sm:translate-x-0" aria-live="polite">
        {items.map((i) => (
          <div key={i.id} className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur ${i.ok ? 'border-emerald-500/25 bg-emerald-950/80 text-emerald-100' : 'border-red-500/30 bg-red-950/85 text-red-100'}`}>
            {i.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0" />}
            <span className="min-w-0 break-words">{i.text}</span>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
