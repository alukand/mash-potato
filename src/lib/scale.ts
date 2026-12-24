// Your scale: every film you have scored, standing on the number you gave it.
// Pure; fetchMyScale (api.ts) reads the rows and FilmScale.tsx draws this.

/** The whole number a score stands on: 7.5 stands on the 8, as it would print. */
export const standsOn = (score: number): number => Math.min(10, Math.max(1, Math.round(score)))

export interface ScaleColumn<T> {
  number: number
  /** Every film on this number, in the order given. */
  films: T[]
  /** The ones worth drawing: all of them, until they are slivers. */
  drawn: T[]
}

/** A sliver of a poster thinner than this is a line, not a film. */
const THINNEST = 0.09

/**
 * Ten columns of posters. All ten share one `step` (how much of a poster shows
 * above the one in front, 1 = all of it), so a column twice as tall holds
 * twice as many. The tallest is never more than `tallest` posters high.
 */
export function scaleColumns<T extends { score: number }>(films: T[], tallest: number): { step: number; columns: ScaleColumn<T>[] } {
  const on = Array.from({ length: 10 }, (_, i) => films.filter((f) => standsOn(f.score) === i + 1))
  const most = Math.max(1, ...on.map((c) => c.length))
  const exact = most === 1 ? 1 : Math.min(1, (tallest - 1) / (most - 1))
  const every = Math.max(1, Math.ceil(THINNEST / exact))
  return {
    step: Math.min(1, exact * every),
    columns: on.map((c, i) => ({ number: i + 1, films: c, drawn: every === 1 ? c : c.filter((_, n) => n % every === 0) })),
  }
}

/** The mean of your numbers, or null with none to average. */
export const averageOf = (films: { score: number }[]): number | null =>
  films.length === 0 ? null : films.reduce((sum, f) => sum + f.score, 0) / films.length
