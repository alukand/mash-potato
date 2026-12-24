import { useState } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import { useBandDrag } from '../hooks/useBandDrag'
import { useMarks } from '../hooks/useMarks'
import { rowId } from '../lib/scoreCard'
import { scoreWord } from '../lib/scoreWord'
import type { CategoryScores } from '../lib/scoring'
import { anchorFor, anchorLine } from '../lib/yardstick'
import type { Anchor } from '../lib/yardstick'
import { YardFilms } from './Yardstick'

interface ScoreRowProps {
  id?: string
  label: string
  /** 1..10, or undefined until the member picks one. Never a made-up 5. */
  value: number | undefined
  /** `undefined` takes a row back to not scored: the drag was a scroll after all. */
  onChange: (value: number | undefined) => void
  disabled?: boolean
  /** Share of the card, for people who set their own weights. */
  weightPct?: number
  /** The row being scored right now: it opens up and lights fully. */
  active?: boolean
  onActive?: () => void
  /** What this member gave the same number before. */
  anchor?: Anchor | null
}

/**
 * One category, as a band of light the length of its number. The whole band is
 * the control: tap it or drag along it. Up and down is the page's, so a thumb
 * on its way past never changes a score (hooks/useBandDrag.ts holds the rules).
 * A real range input sits underneath for keyboards and screen readers.
 *
 * The words are drawn twice, light on the dark band and dark on the lit one,
 * and the lit copy is clipped at the edge: text stays readable wherever the
 * light happens to stop.
 */
export function ScoreRow({
  id,
  label,
  value,
  onChange,
  disabled = false,
  weightPct,
  active = false,
  onActive,
  anchor = null,
}: ScoreRowProps) {
  const scored = value !== undefined
  // A film at exactly this number stands in the number's own place, so the
  // number steps one to the left (or right, where there is no left).
  const exact = active && anchor?.kind === 'exact'

  const drag = useBandDrag({
    value,
    disabled,
    onAt: (f) => {
      onActive?.()
      const v = Math.min(10, Math.floor(f * 10) + 1)
      if (v !== value) onChange(v)
    },
    onBack: onChange,
  })

  const words = (
    <>
      <span className="mp-score-label">
        {label}
        {weightPct !== undefined && <small>{weightPct}%</small>}
      </span>
      {scored && <span className="mp-score-num ">{value}</span>}
      {scored && active && anchor && <span className="mp-yard-text">{anchorLine(anchor)}</span>}
    </>
  )

  return (
    <div
      id={id}
      className="mp-score-row"
      data-on={(active && scored) || undefined}
      // too short a band to hold the name and the number: the number stands beside it
      data-short={(scored && value <= 6) || undefined}
      data-exact={exact ? (value === 1 ? 'after' : 'before') : undefined}
      style={{ '--v': value ?? 0 } as CSSProperties}
    >
      <div
        className="mp-score-track"
        data-scored={scored || undefined}
        data-disabled={disabled || undefined}
        {...drag}
      >
        <input
          type="range"
          min={1}
          max={10}
          step={1}
          value={value ?? 5}
          disabled={disabled}
          aria-label={`${label} score`}
          aria-valuetext={
            scored
              ? `${value} out of 10, ${scoreWord(value)}${active && anchor ? `. ${anchorLine(anchor)}` : ''}`
              : 'Not scored yet'
          }
          onFocus={(e) => e.currentTarget.matches(':focus-visible') && onActive?.()}
          onChange={(e) => {
            onActive?.()
            onChange(Number(e.target.value))
          }}
          onKeyDown={(e: KeyboardEvent) => {
            // from unscored, 5 is where the input already rests, so it needs a key of its own
            if (!scored && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault()
              onActive?.()
              onChange(5)
            }
          }}
          className="mp-score-input"
        />
        <div aria-hidden className="mp-score-layer">
          {words}
          {!scored && (
            <span className="mp-score-keys ">
              {Array.from({ length: 10 }, (_, i) => (
                <span key={i}>{i + 1}</span>
              ))}
            </span>
          )}
        </div>
        {scored && (
          <div aria-hidden className="mp-score-layer mp-score-lit">
            {words}
          </div>
        )}
        {scored && active && anchor && <YardFilms anchor={anchor} />}
      </div>
    </div>
  )
}

interface ScoreRowsProps {
  entries: { key: string; label: string; weight: number }[]
  scores: CategoryScores
  onScore: (key: string, value: number | undefined) => void
  disabled?: boolean
  /** Normie cards have no weights to show. */
  showWeights?: boolean
  /** Whose past scores the Yardstick reads: always the viewer's own. */
  userId: string | null
  /** yardstick markKey of the title on this card, so it never anchors itself. */
  titleKey: string | null
}

/** A scorecard's rows, edge to edge. Every place you score a title uses this. */
export function ScoreRows({ entries, scores, onScore, disabled, showWeights = false, userId, titleKey }: ScoreRowsProps) {
  const marks = useMarks(userId)
  // The row last touched this visit. The Yardstick answers a number you just
  // chose; on a card reopened to check, it would only be noise.
  const [active, setActive] = useState<string | null>(null)
  const total = entries.reduce((sum, e) => sum + e.weight, 0)
  return (
    <div className="bleed-x">
      {entries.map((e) => {
        const value = scores[e.key]
        const on = active === e.key && !disabled
        return (
          <ScoreRow
            key={e.key}
            id={rowId(e.key)}
            label={e.label}
            value={value}
            disabled={disabled}
            weightPct={showWeights && total > 0 ? Math.round((e.weight / total) * 100) : undefined}
            active={on}
            onActive={() => setActive(e.key)}
            onChange={(v) => onScore(e.key, v)}
            anchor={on && value !== undefined ? anchorFor(marks, e.key, value, titleKey) : null}
          />
        )
      })}
    </div>
  )
}
