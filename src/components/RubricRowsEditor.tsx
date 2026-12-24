import { useState } from 'react'
import type { GroupRubricRow } from '../lib/api'
import { DEFAULT_WEIGHTS, RUBRIC_CATALOG, catalogCategory, weightScale } from '../lib/rubricCatalog'
import { Action, Arrow, CloseIcon, CtaButton, IconButton, PlusIcon, Problem } from './ui'
import { WeightRow } from './WeightBands'

/**
 * The one rubric editor: your saved rubrics, a genre's, your part of a group's.
 * How much a category counts and which ones are there are two questions, so
 * they are two views: bands to drag, and a list to change.
 */
export function RubricRowsEditor({
  rows,
  onChange,
  disabled = false,
  reorder = true,
}: {
  rows: GroupRubricRow[]
  onChange: (rows: GroupRubricRow[]) => void
  disabled?: boolean
  reorder?: boolean
}) {
  const [listing, setListing] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  // fixed while the editor is open, so no band moves under another one's thumb
  const [scale] = useState(() => weightScale(rows))
  const sorted = [...rows].sort((a, b) => a.sort - b.sort)
  const on = sorted.filter((r) => r.enabled)
  const total = on.reduce((sum, r) => sum + r.weight, 0)
  const update = (key: string, patch: Partial<GroupRubricRow>) =>
    onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  /** Swap two neighbours on the card. Rows that are off keep their place. */
  function move(index: number, delta: number) {
    const a = on[index]
    const b = on[index + delta]
    if (!a || !b) return
    onChange(sorted.map((r) => (r === a ? b : r === b ? a : r)).map((r, i) => ({ ...r, sort: i })))
  }

  // Off rows keep the weight they had; the rest of the catalogue starts at its default.
  const off = [
    ...sorted.filter((r) => !r.enabled).map((r) => ({ key: r.key, label: r.label })),
    ...RUBRIC_CATALOG.filter((c) => !rows.some((r) => r.key === c.key)),
  ]
  function add(key: string, label: string) {
    if (rows.some((r) => r.key === key)) {
      update(key, { enabled: true })
      return
    }
    const sort = Math.max(-1, ...rows.map((r) => r.sort)) + 1
    onChange([...sorted, { key, label, weight: DEFAULT_WEIGHTS[key] ?? 20, enabled: true, sort }])
  }

  if (!listing) {
    return (
      <div>
        <p className="t-body mb-4 text-muted">Drag a band to say how much it counts. The number is its share of the card.</p>
        <div className="bleed-x flex flex-col gap-0.5">
          {on.map((r) => (
            <WeightRow
              key={r.key}
              label={r.label}
              weight={r.weight}
              share={total > 0 ? Math.round((r.weight / total) * 100) : 0}
              scale={scale}
              active={active === r.key}
              disabled={disabled}
              onActive={() => setActive(r.key)}
              onChange={(weight) => update(r.key, { weight })}
            />
          ))}
        </div>
        {total === 0 && <Problem className="bleed-x mt-0.5">Something has to count. Give one category some weight.</Problem>}
        <Action disabled={disabled} onClick={() => setListing(true)} className="mt-2">
          {reorder ? 'Add, remove or reorder' : 'Add or remove categories'}
        </Action>
      </div>
    )
  }

  return (
    <div>
      <h3 className="t-h3 mb-3 pt-3">On the card</h3>
      <ul className="bleed-x flex flex-col gap-0.5">
        {on.map((r, i) => (
          <li key={r.key} className="flex min-h-14 items-center gap-1 bg-surface pl-5 pr-2">
            <span className="t-row min-w-0 flex-1 truncate">{r.label}</span>
            {reorder && on.length > 1 && (
              <>
                <IconButton label={`Move ${r.label} up`} disabled={disabled || i === 0} onClick={() => move(i, -1)}>
                  <Arrow className="-rotate-90" />
                </IconButton>
                <IconButton label={`Move ${r.label} down`} disabled={disabled || i === on.length - 1} onClick={() => move(i, 1)}>
                  <Arrow className="rotate-90" />
                </IconButton>
              </>
            )}
            {on.length > 1 ? (
              <IconButton label={`Take ${r.label} off the card`} disabled={disabled} onClick={() => update(r.key, { enabled: false })}>
                <CloseIcon />
              </IconButton>
            ) : (
              <span className="t-small pr-3 text-muted">One has to stay</span>
            )}
          </li>
        ))}
      </ul>
      {off.length > 0 && (
        <>
          <h3 className="t-h3 mb-1 mt-9">Add a category</h3>
          <ul className="bleed-x">
            {off.map((c) => (
              <li key={c.key}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => add(c.key, c.label)}
                  className="mp-row flex min-h-16 w-full items-center gap-4 px-5 py-2.5 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className="t-row block">{c.label}</span>
                    <span className="t-small mt-0.5 block text-muted">{catalogCategory(c.key)?.blurb}</span>
                  </span>
                  <PlusIcon />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <CtaButton bleed tone="quiet" onClick={() => setListing(false)} className="mt-4">
        Back to the weights
      </CtaButton>
    </div>
  )
}
