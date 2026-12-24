// The Yardstick: as you set a number, the card shows what you gave that number
// before. Pure: src/lib/api.ts fetchMyMarks reads the rows, this picks from them.
//
// It reads YOUR OWN scores only (solo ratings and locked cards), so nothing
// here can touch the blind rule. It anchors you to yourself: it answers a
// number you already chose and never suggests one, which is why the slider
// shows it only on rows you have moved.

import type { CategoryScores } from './scoring'

/** One past scorecard of yours, reduced to what an anchor needs. */
export interface Mark {
  /** Which title: see markKey. The newest mark per title is the one that counts. */
  key: string
  name: string
  posterPath: string | null
  scores: CategoryScores
  /** ISO time of the card. */
  at: string
}

/** Below this many past scores in a category there is nothing honest to say. */
export const YARDSTICK_FLOOR = 3

export interface AnchorFilm {
  key: string
  name: string
  posterPath: string | null
  score: number
}

export type Anchor =
  | { kind: 'exact'; film: AnchorFilm }
  /** No film at this number: the nearest either side. One side can be missing. */
  | { kind: 'between'; below: AnchorFilm | null; above: AnchorFilm | null }

/** A title's identity across solo ratings and group cards. */
export function markKey(t: {
  titleId: string
  tmdbId: number | null
  mediaType: 'movie' | 'tv'
  part?: { season: number; episode: number | null } | null
}): string {
  if (t.tmdbId === null) return `id:${t.titleId}`
  const part = t.part ? `:s${t.part.season}${t.part.episode === null ? '' : `e${t.part.episode}`}` : ''
  return `${t.mediaType}:${t.tmdbId}${part}`
}

/** Newest first, one per title: a re-rate replaces what you said before. */
export function newestPerTitle(marks: Mark[]): Mark[] {
  const seen = new Set<string>()
  return [...marks]
    .sort((a, b) => b.at.localeCompare(a.at))
    .filter((m) => !seen.has(m.key) && seen.add(m.key))
}

/**
 * What to show beside `value` in `category`, or null for "say nothing".
 * `marks` must come from newestPerTitle. `excludeKey` is the title on the card:
 * on "Rate it again" your old answer would otherwise anchor the new one.
 */
export function anchorFor(
  marks: Mark[],
  category: string,
  value: number,
  excludeKey: string | null = null,
): Anchor | null {
  const films: AnchorFilm[] = []
  for (const m of marks) {
    const score = m.scores[category]
    if (typeof score !== 'number' || m.key === excludeKey) continue
    films.push({ key: m.key, name: m.name, posterPath: m.posterPath, score })
  }
  if (films.length < YARDSTICK_FLOOR) return null

  // `films` is newest first, so the first hit is the most recent one. Always
  // the most recent: picking the most striking film would be cherry-picking.
  const exact = films.find((f) => f.score === value)
  if (exact) return { kind: 'exact', film: exact }

  let below: AnchorFilm | null = null
  let above: AnchorFilm | null = null
  for (const f of films) {
    if (f.score < value && (!below || f.score > below.score)) below = f
    if (f.score > value && (!above || f.score < above.score)) above = f
  }
  return { kind: 'between', below, above }
}

/** The films an anchor names, lowest first. */
export function anchorFilms(anchor: Anchor): AnchorFilm[] {
  return anchor.kind === 'exact' ? [anchor.film] : [anchor.below, anchor.above].filter((f) => f !== null)
}

/** The anchor as one line of copy (also what a screen reader hears). */
export function anchorLine(anchor: Anchor): string {
  if (anchor.kind === 'exact') return `You gave ${anchor.film.name} ${anchor.film.score} too.`
  const { below, above } = anchor
  if (below && above) return `You gave ${below.name} ${below.score}, ${above.name} ${above.score}.`
  if (below) return `Your highest yet. ${below.name} got ${below.score}.`
  if (above) return `Your lowest yet. ${above.name} got ${above.score}.`
  return ''
}
