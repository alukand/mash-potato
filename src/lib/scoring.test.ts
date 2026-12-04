import { describe, it, expect } from 'vitest'
import {
  memberWeightedScore,
  mashedScore,
  weightedSpread,
  categoryStat,
  mostContestedCategory,
  mostUnitedCategory,
  categoryOutlier,
  analyze,
  formatScore,
  type CategoryScores,
  type RubricWeights,
  type MemberScorecard,
} from './scoring'
import { sampleCategories, sampleScorecards, sampleWeights } from './fixtures'

const equalWeights: RubricWeights = {
  story: 1,
  acting: 1,
  cinematography: 1,
  pacing: 1,
  scoreSound: 1,
}

function card(memberId: string, scores: CategoryScores, locked = true): MemberScorecard {
  return { memberId, scores, locked }
}

describe('memberWeightedScore', () => {
  it('with equal weights is the plain mean', () => {
    const scores: CategoryScores = { story: 10, acting: 5, cinematography: 5, pacing: 5, scoreSound: 5 }
    expect(memberWeightedScore(scores, equalWeights)).toBeCloseTo(6) // 30 / 5
  })

  it('weights the categories (Σ score×imp / Σ imp)', () => {
    const scores: CategoryScores = { story: 8, acting: 8, cinematography: 9, pacing: 6, scoreSound: 9 }
    // (8*30 + 8*25 + 9*20 + 6*15 + 9*10) / 100 = 800 / 100
    expect(memberWeightedScore(scores, sampleWeights)).toBeCloseTo(8.0)
  })

  it('is invariant to scaling all weights by a constant', () => {
    const scores: CategoryScores = { story: 8, acting: 8, cinematography: 9, pacing: 6, scoreSound: 9 }
    const scaled: RubricWeights = { story: 60, acting: 50, cinematography: 40, pacing: 30, scoreSound: 20 }
    expect(memberWeightedScore(scores, scaled)).toBeCloseTo(
      memberWeightedScore(scores, sampleWeights),
    )
  })

  it('returns 0 when every weight is 0', () => {
    const scores: CategoryScores = { story: 9, acting: 9, cinematography: 9, pacing: 9, scoreSound: 9 }
    const zero: RubricWeights = { story: 0, acting: 0, cinematography: 0, pacing: 0, scoreSound: 0 }
    expect(memberWeightedScore(scores, zero)).toBe(0)
  })
})

describe('mashedScore', () => {
  it('is the mean of locked members weighted scores', () => {
    // weighted: 8.00, 8.85, 7.65, 8.35 -> mean 8.2125
    expect(mashedScore(sampleScorecards, sampleWeights)).toBeCloseTo(8.2125)
  })

  it('ignores members who have not locked', () => {
    const cards = sampleScorecards.map((c) => (c.memberId === 'devin' ? { ...c, locked: false } : c))
    // mean of 8.00, 8.85, 8.35 = 8.4
    expect(mashedScore(cards, sampleWeights)).toBeCloseTo(8.4)
  })

  it('is null when nobody has locked', () => {
    const cards = sampleScorecards.map((c) => ({ ...c, locked: false }))
    expect(mashedScore(cards, sampleWeights)).toBeNull()
  })
})

describe('weightedSpread', () => {
  it('is max minus min of locked weighted scores', () => {
    expect(weightedSpread(sampleScorecards, sampleWeights)).toBeCloseTo(1.2) // 8.85 - 7.65
  })

  it('is null with no locked members', () => {
    expect(weightedSpread([], sampleWeights)).toBeNull()
  })
})

describe('category analysis', () => {
  it('computes the range per category', () => {
    expect(categoryStat('pacing', sampleScorecards)?.range).toBe(5) // 9 - 4
    expect(categoryStat('cinematography', sampleScorecards)?.range).toBe(1) // 10 - 9
  })

  it('finds the most contested and most united categories', () => {
    expect(mostContestedCategory(sampleCategories, sampleScorecards)?.category).toBe('pacing')
    expect(mostUnitedCategory(sampleCategories, sampleScorecards)?.category).toBe(
      'cinematography',
    )
  })

  it('breaks range ties toward the earlier category', () => {
    const cards = [
      card('a', { story: 2, acting: 2, cinematography: 5, pacing: 5, scoreSound: 5 }),
      card('b', { story: 4, acting: 4, cinematography: 5, pacing: 5, scoreSound: 5 }),
    ]
    // story & acting both range 2; the rest range 0.
    expect(mostContestedCategory(sampleCategories, cards)?.category).toBe('story')
    expect(mostUnitedCategory(sampleCategories, cards)?.category).toBe('cinematography')
  })

  it('identifies the per-category outlier (furthest from the mean)', () => {
    const o = categoryOutlier('pacing', sampleScorecards)
    // pacing 6,9,4,8 -> mean 6.75; Devin at 4 is furthest (dev 2.75)
    expect(o?.memberId).toBe('devin')
    expect(o?.deviation).toBeCloseTo(2.75)
  })

  it('names no outlier when only two members rated the category', () => {
    // One against one is a split, not someone breaking away from a group.
    const cards = [card('a', { story: 2 }), card('b', { story: 9 })]
    expect(categoryOutlier('story', cards)).toBeNull()
    // A third card that skipped the category does not make it a group.
    expect(categoryOutlier('story', [...cards, card('c', { acting: 5 })])).toBeNull()
  })

  it('names no outlier when the furthest members are tied', () => {
    // mean 5: a and c are both 3 away.
    const cards = [card('a', { story: 2 }), card('b', { story: 5 }), card('c', { story: 8 })]
    expect(categoryOutlier('story', cards)).toBeNull()
    // Two members on the same far score are a camp, not an outlier.
    const camp = [card('a', { story: 2 }), card('b', { story: 2 }), card('c', { story: 9 }), card('d', { story: 9 })]
    expect(categoryOutlier('story', camp)).toBeNull()
  })

  it('names no outlier when everyone agrees, or nearly does', () => {
    const same = [card('a', { story: 7 }), card('b', { story: 7 }), card('c', { story: 7 })]
    expect(categoryOutlier('story', same)).toBeNull()
    // One member is furthest, but a range of 2 is not breaking away.
    const close = [card('a', { story: 7 }), card('b', { story: 7 }), card('c', { story: 9 })]
    expect(categoryOutlier('story', close)).toBeNull()
  })

  it('names a real outlier: three raters, a range of 3, one clearly furthest', () => {
    const cards = [card('a', { story: 8 }), card('b', { story: 7 }), card('c', { story: 4 })]
    const o = categoryOutlier('story', cards)
    expect(o?.memberId).toBe('c')
    expect(o?.score).toBe(4)
    expect(o?.mean).toBeCloseTo(19 / 3)
    expect(o?.deviation).toBeCloseTo(7 / 3)
  })

  it('returns null for an empty set', () => {
    expect(categoryStat('story', [])).toBeNull()
    expect(categoryOutlier('story', [])).toBeNull()
    expect(mostContestedCategory(sampleCategories, [])).toBeNull()
  })

  it('counts raters per category', () => {
    const cards = [
      card('a', { story: 8, humor: 9 }),
      card('b', { story: 6 }),
    ]
    expect(categoryStat('story', cards)?.raters).toBe(2)
    expect(categoryStat('humor', cards)?.raters).toBe(1)
  })

  it('never headlines a category only one member rated', () => {
    // humor: one rater, range 0 — would win "united" without the floor.
    // story: both raters, range 2.
    const cards = [
      card('a', { story: 8, humor: 9 }),
      card('b', { story: 6 }),
    ]
    const cats = ['story', 'humor']
    expect(mostUnitedCategory(cats, cards)?.category).toBe('story')
    expect(mostContestedCategory(cats, cards)?.category).toBe('story')
    // Nobody shares a category: no agreement or clash to headline at all.
    const disjoint = [card('a', { story: 8 }), card('b', { humor: 6 })]
    expect(mostUnitedCategory(cats, disjoint)).toBeNull()
    expect(mostContestedCategory(cats, disjoint)).toBeNull()
  })
})

describe('dynamic categories', () => {
  it('skips categories a member has no score for (weight excluded)', () => {
    // 'humor' only counts for the member who scored it.
    const weights: RubricWeights = { story: 1, humor: 1 }
    expect(memberWeightedScore({ story: 8 }, weights)).toBeCloseTo(8)
    expect(memberWeightedScore({ story: 8, humor: 4 }, weights)).toBeCloseTo(6)
  })

  it('computes stats only over members who scored the category', () => {
    const cards = [
      card('a', { story: 8, humor: 10 }),
      card('b', { story: 6 }), // scored before Humor existed
    ]
    const stat = categoryStat('humor', cards)
    expect(stat?.mean).toBe(10)
    expect(stat?.range).toBe(0)
  })
})

describe('analyze', () => {
  it('bundles the reveal headline numbers', () => {
    const a = analyze(sampleCategories, sampleScorecards, sampleWeights)
    expect(a.mashed).toBeCloseTo(8.2125)
    expect(a.spread).toBeCloseTo(1.2)
    expect(a.lockedCount).toBe(4)
    expect(a.totalCount).toBe(4)
    expect(a.mostContested?.category).toBe('pacing')
    expect(a.mostUnited?.category).toBe('cinematography')
    expect(a.outlier?.memberId).toBe('devin')
  })

  it('reports no outlier for a two-person round', () => {
    const cards = [
      card('a', { story: 9, acting: 6 }),
      card('b', { story: 3, acting: 6 }),
    ]
    const a = analyze(['story', 'acting'], cards, { story: 1, acting: 1 })
    expect(a.mostContested?.category).toBe('story')
    expect(a.outlier).toBeNull()
  })
})

describe('formatScore', () => {
  it('shows one decimal place', () => {
    expect(formatScore(8.2125)).toBe('8.2')
    expect(formatScore(8)).toBe('8.0')
  })

  it('shows an em dash for null or NaN', () => {
    expect(formatScore(null)).toBe('—')
    expect(formatScore(NaN)).toBe('—')
  })
})
