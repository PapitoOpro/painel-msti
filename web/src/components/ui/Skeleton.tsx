/** Still gray blocks in the shape of the content while it loads (no shimmer: nothing loops). */
export function Skeleton({ lines = 4, className }: { lines?: number; className?: string }) {
  return (
    <div className={`skeleton${className ? ` ${className}` : ''}`} aria-busy="true" aria-label="Carregando">
      <span className="skeleton__block skeleton__block--title" />
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="skeleton__block" style={{ width: `${92 - ((i * 17) % 40)}%` }} />
      ))}
    </div>
  );
}

/** Page placeholder: header line plus one card. */
export function PageSkeleton({ lines = 5 }: { lines?: number }) {
  return (
    <>
      <span className="skeleton__block skeleton__block--heading" aria-hidden="true" />
      <section className="card">
        <Skeleton lines={lines} />
      </section>
    </>
  );
}
