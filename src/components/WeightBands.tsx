import type { CSSProperties } from 'react'
import { useBandDrag } from '../hooks/useBandDrag'
import { weightScale } from '../lib/rubricCatalog'

/**
 * What a category counts for, as a band as long as its weight: the same shape
 * as a score, because it is the same question asked of the category. The
 * number is its share of the card, which is what the card prints. With
 * `onChange` the band is the control, exactly like a score row.
 */
export function WeightRow({
  label,
  weight,
  share,
  mine,
  scale,
  active = false,
  disabled = false,
  onActive,
  onChange,
}: {
  label: string
  weight: number
  /** Percent of the card. */
  share: number
  /** Percent of your own card, beside what the group's came to. */
  mine?: number
  /** The weight a full-width band stands for. */
  scale: number
  active?: boolean
  disabled?: boolean
  onActive?: () => void
  onChange?: (weight: number) => void
}) {
  const set = (w: number) => {
    onActive?.()
    if (w !== weight) onChange?.(w)
  }
  const drag = useBandDrag({
    value: weight,
    disabled: disabled || !onChange,
    onAt: (f) => set(Math.round((f * scale) / 5) * 5),
    onBack: (was) => onChange?.(was),
  })
  const words = (
    <>
      <span className="mp-score-label">{label}</span>
      <span className="mp-weight-num">
        {mine !== undefined && <small>you {mine}%</small>}
        {share}%
      </span>
    </>
  )
  return (
    <div
      className="mp-weight"
      data-on={active || undefined}
      data-still={!onChange || undefined}
      style={{ '--w': (weight / scale) * 100 } as CSSProperties}
      {...(onChange ? drag : {})}
    >
      {onChange && (
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={weight}
          disabled={disabled}
          aria-label={`${label} weight`}
          aria-valuetext={`${weight}, ${share}% of the card`}
          onFocus={(e) => e.currentTarget.matches(':focus-visible') && onActive?.()}
          onChange={(e) => set(Number(e.target.value))}
          className="mp-score-input"
        />
      )}
      <div aria-hidden={onChange ? true : undefined} className="mp-score-layer">
        {words}
      </div>
      <div aria-hidden className="mp-score-layer mp-weight-lit">
        {words}
      </div>
    </div>
  )
}

interface Weight {
  key: string
  label: string
  weight: number
  /** What you gave it, when the rows are what a whole group came to. */
  mine?: number
}

const shareOf = (value: number, total: number) => (total > 0 ? Math.round((value / total) * 100) : 0)

/** A rubric to read, in the order it stands on the card. Pass only what is on it. */
export function WeightBands({ rows }: { rows: Weight[] }) {
  const total = rows.reduce((sum, r) => sum + r.weight, 0)
  const ours = rows.reduce((sum, r) => sum + (r.mine ?? 0), 0)
  const scale = weightScale(rows)
  return (
    <div className="bleed-x flex flex-col gap-0.5">
      {rows.map((r) => (
        <WeightRow
          key={r.key}
          label={r.label}
          weight={r.weight}
          share={shareOf(r.weight, total)}
          mine={r.mine === undefined ? undefined : shareOf(r.mine, ours)}
          scale={scale}
        />
      ))}
    </div>
  )
}
