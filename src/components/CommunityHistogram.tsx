/**
 * How everyone's scores spread, as ten bands of light standing on the same ten
 * columns a score row has: the more people gave a number, the taller and
 * brighter it is. The number above it (TitleCrowd) says the average.
 */
export function CommunityHistogram({
  bins,
}: {
  /** 10 slots: bins[i] = how many gave it (i + 1). */
  bins: number[]
}) {
  const most = Math.max(...bins)
  if (!(most > 0)) return null
  const said = bins.flatMap((n, i) => (n > 0 ? [`${n} gave it ${i + 1}`] : [])).join(', ')

  return (
    <div role="img" aria-label={`The spread: ${said}.`} className="bleed-x">
      <div className="flex h-[136px] items-end gap-0.5">
        {bins.map((n, i) => {
          const share = n / most
          return (
            <span
              key={i}
              className="flex-1 transition-[height,background-color] duration-300"
              style={{
                height: n > 0 ? `${Math.max(12, Math.round(share * 100))}%` : 4,
                // faded, not mixed: iOS 15 drops an inline color-mix, bars and all
                backgroundColor: n > 0 ? 'var(--color-accent)' : 'var(--color-surface-2)',
                opacity: n > 0 ? 0.25 + share * 0.75 : 1,
              }}
            />
          )
        })}
      </div>
      <div className="t-row mt-2 grid grid-cols-10 text-center" style={{ fontWeight: 600 }}>
        {bins.map((_, i) => (
          <span key={i}>{i + 1}</span>
        ))}
      </div>
    </div>
  )
}
