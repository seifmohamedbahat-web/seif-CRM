/** Shown at once after a click, while the numbers of the page are read. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="animate-pulse">
      <div className="mb-8 mt-1 h-7 w-44 rounded-lg bg-tint2" />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-28 rounded-xl border border-line bg-surface" />)}</div>
      <div className="h-72 rounded-xl border border-line bg-surface" />
    </div>
  );
}
