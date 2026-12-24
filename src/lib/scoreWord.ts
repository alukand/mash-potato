/**
 * Anchor word for a 1..10 score, for a screen reader's ear: ten-point scales
 * drift toward "7 means shrug", and naming the bands keeps the low half in play.
 */
export function scoreWord(score: number): string {
  if (score <= 2) return 'brutal'
  if (score <= 4) return 'rough'
  if (score <= 6) return 'fine'
  if (score <= 8) return 'great'
  return 'all-timer'
}
