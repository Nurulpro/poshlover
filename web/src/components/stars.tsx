const STAR = "m12 2.6 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9L12 2.6Z";

/** A rating as five stars, filled to the exact fraction. */
export function Stars({ rating, size = 16 }: { rating: number; size?: number }) {
  const row = (className: string) => (
    <span className={`flex ${className}`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <svg key={i} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className="shrink-0" aria-hidden="true">
          <path d={STAR} />
        </svg>
      ))}
    </span>
  );
  return (
    <span role="img" aria-label={`${rating} out of 5 stars`} className="relative inline-block align-middle">
      {row("text-line")}
      <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${rating * 20}%` }}>
        {row("text-bottle")}
      </span>
    </span>
  );
}
