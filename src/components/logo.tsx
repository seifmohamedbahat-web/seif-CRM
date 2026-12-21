/** The CRM's icon is Seif's own photo (same one as the portfolio). */
export function LogoMark({ size = 36 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/seif.webp" alt="" width={size} height={size} className="shrink-0 rounded-full border border-white/10 object-cover" style={{ width: size, height: size }} />;
}
export function Wordmark() {
  return (
    <div className="flex items-center gap-3">
      <LogoMark />
      <div className="text-base font-semibold tracking-tight">Seifo CRM</div>
    </div>
  );
}
