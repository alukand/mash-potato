import type { CategoryScores } from './scoring'

/** The DOM id of a category's row, so a Lock tapped too early can find it. */
export const rowId = (key: string) => `score-row-${key}`

/** The rows on a card that have no score yet, in card order. */
export function unscored<T extends { key: string }>(entries: T[], scores: CategoryScores): T[] {
  return entries.filter((e) => typeof scores[e.key] !== 'number')
}

/** The card with one row set, or taken back to not scored. */
export function withScore(scores: CategoryScores, key: string, value: number | undefined): CategoryScores {
  const next = { ...scores }
  if (value === undefined) delete next[key]
  else next[key] = value
  return next
}

/** Bring a row up into view. */
export function showRow(key: string): void {
  document.getElementById(rowId(key))?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}
