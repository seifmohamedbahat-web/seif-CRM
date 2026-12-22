/** An answer cut into pieces for the voice. The first is short, so that it is heard early while the rest is still being made. */
export function spokenParts(text: string): string[] {
  const clean = text.replace(/https?:\/\/\S+/g, '').replace(/[*_`#>|]/g, '').replace(/\s+/g, ' ').trim();
  const out: string[] = [];
  for (const s of clean.split(/(?<=[.!?؟…])\s+/).filter(Boolean)) {
    const last = out.at(-1);
    if (last !== undefined && last.length + s.length < 380 && (out.length > 1 || last.length < 40)) out[out.length - 1] = `${last} ${s}`; else out.push(s);
  }
  return out.flatMap((p) => p.match(/.{1,400}(?=\s|$)|.{1,400}/g)?.map((x) => x.trim()) ?? []).filter(Boolean);
}
