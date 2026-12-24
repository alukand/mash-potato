/** It worked. Purely visual: no sound, no blocking, and the words beside it say what. */
export function SuccessMark({ size = 44 }: { size?: number }) {
  return (
    <span
      aria-hidden
      className="mp-success-mark grid shrink-0 place-items-center bg-accent text-on-accent"
      style={{ width: size, height: size }}
    >
      <svg width={size * 0.6} height={size * 0.6} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4">
        <path className="mp-check-draw" pathLength="1" d="m3.5 12.5 6 6 11-13" />
      </svg>
    </span>
  )
}

/** Something is on its way: two bands of the page's own colour, and what is coming. */
export function LoadingCards({ label = 'Getting things ready…' }: { label?: string }) {
  return (
    <div role="status">
      <p className="t-body mb-4 text-muted">{label}</p>
      <div aria-hidden className="bleed-x flex flex-col gap-0.5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="mp-skeleton h-24" style={{ opacity: 1 - i * 0.28 }} />
        ))}
      </div>
    </div>
  )
}
