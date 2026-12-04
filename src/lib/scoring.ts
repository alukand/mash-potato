// Mash Potato — scoring core.
// ALL group-scoring math lives here so it can be unit-tested in isolation
// (see scoring.test.ts). Pure functions only: no I/O, no React, no Supabase.
// Blindness/reveal is enforced server-side (Supabase RLS) — never here.
//
// Categories are DYNAMIC: each session snapshots an ordered category list
// (see rubricCatalog.ts + reveal_sessions.rubric), so every function here
// either takes the category list explicitly or derives it from the weights.

/** A category key, e.g. 'story' or 'fearFactor' (see rubricCatalog.ts). */
export type CategoryId = string

/** A member's 1–10 rating per category. */
export type CategoryScores = Record<CategoryId, number>

/**
 * The rubric in force for a session: how much each category counts
 * ("importance"). Weights are arbitrary non-negative numbers — they need not
 * sum to 100, because the weighted average normalises by their total.
 */
export type RubricWeights = Record<CategoryId, number>

/** One member's scorecard for a single title. */
export interface MemberScorecard {
  memberId: string
  scores: CategoryScores
  /** Mashed only counts members who have locked in their scores. */
  locked: boolean
  /** "In one sentence, what was it about?" — display-only, no math. */
  oneLiner?: string | null
}

/**
 * A member's weighted score: Σ(score × importance) / Σ(importance), over the
 * categories present in `weights`. Categories the member has no score for are
 * skipped entirely (their weight doesn't count against them — this keeps
 * pre-migration scorecards and mid-session rubric edits fair).
 * Returns 0 when nothing overlaps (a degenerate case the UI must prevent).
 */
export function memberWeightedScore(
  scores: CategoryScores,
  weights: RubricWeights,
): number {
  let weightedSum = 0
  let totalWeight = 0
  for (const id of Object.keys(weights)) {
    const score = scores[id]
    if (typeof score !== 'number') continue
    weightedSum += score * weights[id]
    totalWeight += weights[id]
  }
  return totalWeight === 0 ? 0 : weightedSum / totalWeight
}

/**
 * The group "Mashed" score: the mean of the weighted scores of the members who
 * have LOCKED in. Returns null when nobody has locked yet.
 */
export function mashedScore(
  scorecards: MemberScorecard[],
  weights: RubricWeights,
): number | null {
  const locked = scorecards.filter((s) => s.locked)
  if (locked.length === 0) return null
  const total = locked.reduce(
    (sum, s) => sum + memberWeightedScore(s.scores, weights),
    0,
  )
  return total / locked.length
}

/** Spread of locked members' weighted scores (max − min) — "how split were we". */
export function weightedSpread(
  scorecards: MemberScorecard[],
  weights: RubricWeights,
): number | null {
  const values = scorecards
    .filter((s) => s.locked)
    .map((s) => memberWeightedScore(s.scores, weights))
  if (values.length === 0) return null
  return Math.max(...values) - Math.min(...values)
}

/** Stats for one category across the given scorecards. */
export interface CategoryStat {
  category: CategoryId
  mean: number
  min: number
  max: number
  /** max − min: how much the group disagreed on this category. */
  range: number
  /** How many members rated it — extras are per-member, so this can trail the group. */
  raters: number
}

export function categoryStat(
  category: CategoryId,
  scorecards: MemberScorecard[],
): CategoryStat | null {
  const values = scorecards
    .map((s) => s.scores[category])
    .filter((v): v is number => typeof v === 'number')
  if (values.length === 0) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  return { category, mean, min, max, range: max - min, raters: values.length }
}

/** Stats for every category, in the given (session snapshot) order. */
export function allCategoryStats(
  categories: CategoryId[],
  scorecards: MemberScorecard[],
): CategoryStat[] {
  const stats: CategoryStat[] = []
  for (const id of categories) {
    const stat = categoryStat(id, scorecards)
    if (stat) stats.push(stat)
  }
  return stats
}

/**
 * Most contested category = widest range of member scores.
 * Ties break toward the earlier category in the given order.
 * One voice can neither agree nor clash: categories fewer than two members
 * rated (per-member extras) never headline. Null when none qualify.
 */
export function mostContestedCategory(
  categories: CategoryId[],
  scorecards: MemberScorecard[],
): CategoryStat | null {
  const stats = allCategoryStats(categories, scorecards).filter((s) => s.raters >= 2)
  if (stats.length === 0) return null
  return stats.reduce((best, s) => (s.range > best.range ? s : best))
}

/**
 * Most united category = narrowest range.
 * Ties break toward the earlier category in the given order.
 * Same two-rater floor as mostContestedCategory.
 */
export function mostUnitedCategory(
  categories: CategoryId[],
  scorecards: MemberScorecard[],
): CategoryStat | null {
  const stats = allCategoryStats(categories, scorecards).filter((s) => s.raters >= 2)
  if (stats.length === 0) return null
  return stats.reduce((best, s) => (s.range < best.range ? s : best))
}

/** The member who diverged most from the group on a given category. */
export interface Outlier {
  memberId: string
  category: CategoryId
  score: number
  mean: number
  /** Absolute distance from the category mean. */
  deviation: number
}

/** Below this many raters there is no group to break away from. */
const OUTLIER_MIN_RATERS = 3
/** Below this range nobody is far enough out to name. */
const OUTLIER_MIN_RANGE = 3

/**
 * The one member who broke away from the group on a category, or null when
 * nobody did. Two raters are a split, not a breakaway; a tie for furthest
 * names no one; and full agreement has nobody to name at all. So it takes
 * three raters, a range of at least 3, and one member strictly further from
 * the mean than every other.
 */
export function categoryOutlier(
  category: CategoryId,
  scorecards: MemberScorecard[],
): Outlier | null {
  const stat = categoryStat(category, scorecards)
  if (!stat || stat.raters < OUTLIER_MIN_RATERS || stat.range < OUTLIER_MIN_RANGE) return null
  let outlier: Outlier | null = null
  let tied = false
  for (const s of scorecards) {
    const score = s.scores[category]
    if (typeof score !== 'number') continue
    const deviation = Math.abs(score - stat.mean)
    if (outlier === null || deviation > outlier.deviation + 1e-9) {
      outlier = {
        memberId: s.memberId,
        category,
        score,
        mean: stat.mean,
        deviation,
      }
      tied = false
    } else if (deviation > outlier.deviation - 1e-9) {
      tied = true
    }
  }
  return tied ? null : outlier
}

/** Everything the Reveal headline needs, computed from a set of scorecards. */
export interface MashAnalysis {
  mashed: number | null
  spread: number | null
  lockedCount: number
  totalCount: number
  perMember: { memberId: string; weighted: number; locked: boolean }[]
  mostContested: CategoryStat | null
  mostUnited: CategoryStat | null
  /** Who broke away on the most contested category; null when nobody did. */
  outlier: Outlier | null
}

export function analyze(
  categories: CategoryId[],
  scorecards: MemberScorecard[],
  weights: RubricWeights,
): MashAnalysis {
  const locked = scorecards.filter((s) => s.locked)
  const mostContested = mostContestedCategory(categories, locked)
  return {
    mashed: mashedScore(scorecards, weights),
    spread: weightedSpread(scorecards, weights),
    lockedCount: locked.length,
    totalCount: scorecards.length,
    perMember: scorecards.map((s) => ({
      memberId: s.memberId,
      weighted: memberWeightedScore(s.scores, weights),
      locked: s.locked,
    })),
    mostContested,
    mostUnited: mostUnitedCategory(categories, locked),
    outlier: mostContested
      ? categoryOutlier(mostContested.category, locked)
      : null,
  }
}

/** Format a score for display: one decimal, or an em dash when null/NaN. */
export function formatScore(value: number | null): string {
  if (value === null || Number.isNaN(value)) return '—'
  return (Math.round(value * 10) / 10).toFixed(1)
}
