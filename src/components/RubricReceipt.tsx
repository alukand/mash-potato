import type { ResolvedRubricEntry } from '../lib/rubricCatalog'
import { listNames } from '../lib/nightWords'

interface RubricReceiptProps {
  /** Resolved categories with provenance (group rows vs genre auto-adds). */
  entries: ResolvedRubricEntry[]
  title?: string
  /**
   * Normie groups score the whole card, so a genre add-on is just another row
   * there rather than something each member opts into.
   */
  extrasAreOptIn?: boolean
  className?: string
}

/**
 * The rubric "receipt": what tonight's round will be scored on, shown before
 * anyone scores. A receipt, never a form: weights live on the group and never
 * change per movie. In Cinephile groups whether to rate a genre add-on is each
 * member's own call on their card (skip it and it simply isn't on it).
 */
export function RubricReceipt({ entries, title = 'What you score', extrasAreOptIn = true, className = '' }: RubricReceiptProps) {
  if (entries.length === 0) return null
  const total = entries.reduce((sum, e) => sum + e.weight, 0)
  const added = entries.filter((e) => e.source === 'genre')
  return (
    <div className={className}>
      <p className="t-row">{title}</p>
      <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
        {entries.map((e) => (
          <li key={e.key} className="t-body whitespace-nowrap">
            {e.label} <span className="t-small text-muted">{total > 0 ? Math.round((e.weight / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
      {added.length > 0 && (
        <p className="t-body mt-3 text-muted">
          {listNames(added.map((e) => e.label))} {added.length === 1 ? 'is' : 'are'} here because of the genre.{' '}
          {extrasAreOptIn ? 'Everyone decides for themselves whether to score it.' : ''}
        </p>
      )}
    </div>
  )
}
