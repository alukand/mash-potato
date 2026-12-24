// A group's cards for scoring.test.ts. Nothing in the app reads this.

import type { MemberScorecard, RubricWeights } from './scoring'

/** The sample rubric's category order (ties break toward earlier entries). */
export const sampleCategories = ['story', 'acting', 'cinematography', 'pacing', 'scoreSound']

/** Sample group rubric. (Sums to 100 here, but weights need not.) */
export const sampleWeights: RubricWeights = {
  story: 30,
  acting: 25,
  cinematography: 20,
  pacing: 15,
  scoreSound: 10,
}

/** Four locked scorecards. Pacing is contested; cinematography is united. */
export const sampleScorecards: MemberScorecard[] = [
  { memberId: 'you', locked: true, scores: { story: 8, acting: 8, cinematography: 9, pacing: 6, scoreSound: 9 } },
  { memberId: 'mara', locked: true, scores: { story: 9, acting: 8, cinematography: 10, pacing: 9, scoreSound: 8 } },
  { memberId: 'devin', locked: true, scores: { story: 7, acting: 9, cinematography: 9, pacing: 4, scoreSound: 9 } },
  { memberId: 'sam', locked: true, scores: { story: 9, acting: 7, cinematography: 10, pacing: 8, scoreSound: 7 } },
]
