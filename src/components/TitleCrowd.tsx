import type { ModeScores } from '../lib/api'
import { TASTE_MODES } from '../lib/rubricCatalog'
import type { TasteMode } from '../lib/rubricCatalog'
import { formatScore } from '../lib/scoring'
import { CommunityHistogram } from './CommunityHistogram'
import { Chip, Problem, SectionTitle } from './ui'

export type Crowd = TasteMode | 'all'

interface TitleCrowdProps {
  /** Null: it could not be read, which is not the same as nobody having scored. */
  scores: ModeScores | null
  /** Which crowd I score with. */
  myMode: TasteMode | null
  /** Whose numbers are on screen. */
  crowd: Crowd
  /** The chip just tapped, while its bars are still on their way. */
  pending: Crowd | null
  bins: number[]
  onCrowd: (crowd: Crowd) => void
  onRetry: () => void
}

/**
 * What everyone here gave it on their own. Medium weight and "from 23 people":
 * a black number would be a group's Mashed, and this is nobody's night.
 */
export function TitleCrowd({ scores, myMode, crowd, pending, bins, onCrowd, onRetry }: TitleCrowdProps) {
  const total = (scores?.casual.count ?? 0) + (scores?.buff.count ?? 0)
  // Everyone is the two crowds together, each weighed by its head count.
  const everyone = (() => {
    const parts = [scores?.casual, scores?.buff].filter(
      (p): p is { count: number; mashed: number } => p !== undefined && p.mashed !== null && p.count > 0,
    )
    const n = parts.reduce((sum, p) => sum + p.count, 0)
    return n === 0 ? null : parts.reduce((sum, p) => sum + p.mashed * p.count, 0) / n
  })()
  const shown = crowd === 'all' ? { count: total, mashed: everyone } : (scores?.[crowd] ?? { count: 0, mashed: null })

  return (
    <section aria-labelledby="title-crowd">
      <SectionTitle id="title-crowd">What everyone gave it</SectionTitle>
      {scores === null ? (
        <Problem className="bleed-x" onRetry={onRetry}>
          Could not load what everyone gave it.
        </Problem>
      ) : total === 0 ? (
        <p className="t-body text-muted">Nobody has scored it alone yet. Yours would be the first.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {(['all', 'casual', 'buff'] as const).map((c) => (
              <Chip key={c} on={(pending ?? crowd) === c} onClick={() => onCrowd(c)}>
                {c === 'all' ? 'Everyone' : TASTE_MODES[c].plural}
              </Chip>
            ))}
          </div>
          {shown.count === 0 || shown.mashed === null ? (
            // one crowd can be empty while the other has scored it
            <p className="t-body mt-5 text-muted">
              {crowd === 'all' ? 'No scores to show yet.' : `No ${TASTE_MODES[crowd].plural} have scored it yet.`}
            </p>
          ) : (
            <>
              <p className="mt-5 flex items-end gap-3">
                <span className="t-num" style={{ fontSize: 76, lineHeight: 0.8 }}>
                  {formatScore(shown.mashed)}
                </span>
                <span className="t-body" style={{ lineHeight: 1 }}>
                  from {shown.count} {shown.count === 1 ? 'person' : 'people'}
                </span>
              </p>
              <div className="mt-5">
                <CommunityHistogram bins={bins} />
              </div>
            </>
          )}
          <p className="t-small mt-4 text-muted">
            Normies and Cinephiles score on different cards.
            {myMode && ` You score as a ${TASTE_MODES[myMode].label}.`}
          </p>
        </>
      )}
    </section>
  )
}
