export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-[28%] bg-gradient-to-br from-blue-400 via-blue-600 to-cyan-400 p-px shadow-glow" style={{ width: size, height: size }}>
      <span className="flex h-full w-full items-center justify-center rounded-[27%] bg-[#0b0b0c] font-mono font-semibold tracking-tighter text-blue-300" style={{ fontSize: Math.round(size * 0.36) }}>
        &lt;/&gt;
      </span>
    </span>
  );
}
export function Wordmark() {
  return (
    <div className="flex items-center gap-3">
      <LogoMark />
      <div className="leading-none">
        <div className="text-[13px] font-extrabold uppercase tracking-[0.24em]">Seif Mohamed</div>
        <div className="mt-1.5 text-[9px] font-bold uppercase tracking-[0.34em] text-brand-400">Seifo · Agency OS</div>
      </div>
    </div>
  );
}
