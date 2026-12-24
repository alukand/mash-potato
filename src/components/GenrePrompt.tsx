import { genreDef } from '../lib/genres'
import type { GenreKey } from '../lib/genres'
import { CtaButton } from './ui'

// The once-per-genre question (lib/genres.ts needsGenrePrompt): keep the
// genre's standard, or make your own rubric for it. Solo, your new rubric
// applies to the rating in front of you. In a round, the round keeps the
// weights it started with (DESIGN.md "Rubric cadence"), so yours counts from
// your next round of that genre.
export function GenrePrompt({
  genre,
  where,
  busy = false,
  onKeepStandard,
  onMakeOwn,
}: {
  genre: GenreKey
  where: 'solo' | 'round'
  busy?: boolean
  onKeepStandard: () => void
  onMakeOwn: () => void
}) {
  const g = genreDef(genre)
  return (
    <div role="status">
      <h3 className="t-h3">{where === 'solo' ? `Your first ${g.label} rating` : `Your first ${g.label} round`}</h3>
      <p className="t-body mb-4 mt-1.5 text-muted">
        {where === 'solo'
          ? `The standard ${g.label} rubric ${g.change}. Rate with it, or make your own ${g.label} rubric: it is used for every ${g.label} title you rate, alone and in your groups.`
          : `This round uses the standard ${g.label} rubric for you: it ${g.change}. Make your own and it counts from your next ${g.label} round, in all your groups.`}
      </p>
      <div className="bleed-x flex flex-col gap-0.5">
        <CtaButton tone="quiet" disabled={busy} onClick={onKeepStandard}>
          {where === 'solo' ? 'Use the standard' : 'Keep the standard'}
        </CtaButton>
        <CtaButton tone="quiet" arrow disabled={busy} onClick={onMakeOwn}>
          Make my own
        </CtaButton>
      </div>
    </div>
  )
}
