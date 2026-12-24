import { useState } from 'react'
import { formatScore, memberWeightedScore } from '../lib/scoring'
import type { MemberScorecard } from '../lib/scoring'
import type { SessionRubricEntry } from '../lib/api'
import { weightsFromRubric } from '../lib/mapping'
import { Action, Chevron } from './ui'

interface MashMathProps {
  rubric: SessionRubricEntry[]
  /** Locked scorecards only. */
  scorecards: MemberScorecard[]
  userId: string
  memberName: (id: string) => string
  mashed: number | null
}

// How the Mashed is built, with this night's own numbers: your scores times
// the rubric's weights, added up, then averaged across everyone who locked in.
// Pure presentation; all math comes from scoring.ts.
export function MashMath({ rubric, scorecards, userId, memberName, mashed }: MashMathProps) {
  const [open, setOpen] = useState(false)

  const weights = weightsFromRubric(rubric)
  const myCard = scorecards.find((s) => s.memberId === userId) ?? scorecards[0]
  const whose = myCard?.memberId === userId ? 'your' : `${memberName(myCard?.memberId ?? '')}'s`

  if (!myCard || rubric.length === 0) return null

  // Shares of THIS card: a category it does not carry is out of the total,
  // the way memberWeightedScore leaves it out, so the rows add up to the
  // weighted score printed under them.
  const carried = rubric.filter((e) => typeof myCard.scores[e.key] === 'number')
  const weightTotal = carried.reduce((sum, e) => sum + e.weight, 0)
  const rows = carried.map((e) => ({
    key: e.key,
    label: e.label,
    score: myCard.scores[e.key],
    pct: weightTotal > 0 ? (e.weight / weightTotal) * 100 : 0,
  }))

  return (
    <section>
      <Action expanded={open} icon={<Chevron open={open} />} onClick={() => setOpen((o) => !o)}>
        How the Mashed works
      </Action>
      {open && (
        <div className="mp-view-enter pb-6">
          <p className="t-body mb-4">
            Each score counts for as much as its category does. This is {whose} card.
          </p>
          <table className="w-full border-separate border-spacing-y-2">
            <thead className="sr-only">
              <tr>
                <th>Category</th>
                <th>Score</th>
                <th>Weight</th>
                <th>Adds</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} >
                  <th scope="row" className="t-body text-left font-semibold">
                    {r.label}
                  </th>
                  <td className="t-body w-8 text-right">{r.score}</td>
                  <td className="t-body w-16 text-right">
                    <span aria-hidden>× </span>
                    {Math.round(r.pct)}%
                  </td>
                  <td className="t-body w-12 text-right font-bold">{((r.score * r.pct) / 100).toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="t-body mt-3 flex items-baseline justify-between">
            Added up <span className="t-num text-[30px]">{formatScore(memberWeightedScore(myCard.scores, weights))}</span>
          </p>
          <p className="t-body mt-5">
            Then everyone's number is averaged:{' '}
            {scorecards
              .map((s) => `${memberName(s.memberId)} ${formatScore(memberWeightedScore(s.scores, weights))}`)
              .join(', ')}
            .
          </p>
          <p className="mt-4 flex items-end justify-between">
            <span className="t-h3">Mashed</span>
            <span className="t-mash" style={{ fontSize: 64 }}>
              {formatScore(mashed)}
            </span>
          </p>
        </div>
      )}
    </section>
  )
}
