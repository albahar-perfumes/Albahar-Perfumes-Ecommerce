/** Pair decorative loading shapes with a status message in their container. */
export function Skeleton({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={`store-skeleton ${className}`} />
}
