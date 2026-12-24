import { useBackdrop } from '../hooks/useBackdrop'
import type { SessionInfo } from '../lib/api'
import { nightWhen } from '../lib/nightWords'
import { nightAt } from '../lib/pulse'
import { formatScore } from '../lib/scoring'
import { BigNumber } from './BigNumber'
import { Film, Still } from './Film'
import { FitTitle } from './FitTitle'
import { Headline } from './Headline'
import { CtaButton } from './ui'

/**
 * The last night, at the top of a page with no round open: its photograph, its
 * Mashed, what it came down to. Sealed for you, it stays dim and asks for your
 * card instead.
 */
export function NightHero({
  session,
  mashed,
  headline,
  groupName,
  top = true,
  onOpen,
}: {
  session: SessionInfo
  mashed: number | null
  headline: string | null
  groupName?: string
  /** The top of the screen: the still runs up behind the clock. */
  top?: boolean
  onOpen: () => void
}) {
  const backdrop = useBackdrop(session.titleTmdbId, session.mediaType)
  const when = `${nightWhen(nightAt(session))}${groupName ? ` in ${groupName}` : ''}`
  const height = top ? 'calc(212px + env(safe-area-inset-top))' : 180

  if (mashed === null) {
    return (
      <section aria-label={`${session.titleName}, sealed`} className="bleed-x">
        <button type="button" onClick={onOpen} className="relative block w-full text-left">
          <Still backdropPath={backdrop} posterPath={session.posterPath} className="!absolute inset-0" />
          <span
            className="relative flex flex-col justify-end px-5 pb-4"
            style={{ minHeight: top ? 'calc(362px + env(safe-area-inset-top))' : 300 }}
          >
            <FitTitle as="p" className="mb-4">
              {session.titleName}
            </FitTitle>
            <span className="t-body block">{when}, they went ahead without your card. Score it to see theirs.</span>
          </span>
        </button>
        <CtaButton arrow onClick={onOpen}>
          Score it blind
        </CtaButton>
      </section>
    )
  }

  return (
    <Film posterPath={session.posterPath} className="bleed-x">
      <section aria-label={`${session.titleName}, revealed`}>
        <button type="button" onClick={onOpen} className="block w-full text-left">
          <span className="block" style={{ height }}>
            <Still backdropPath={backdrop} posterPath={session.posterPath} lights="up" className="h-full" />
          </span>
          <span className="flex items-end gap-4 px-5 pb-5 pt-6">
            <BigNumber max={212}>{formatScore(mashed)}</BigNumber>
            <span className="min-w-0 pb-0.5">
              <span className="t-h3 block">Mashed</span>
              <span className="t-small mt-0.5 block">{session.titleName}</span>
            </span>
          </span>
          <span className="t-h2 block px-5" style={{ fontSize: 34 }}>
            <Headline>{headline ?? 'One card so far.'}</Headline>
          </span>
          <span className="t-small mt-2 block px-5 pb-5">{when}</span>
        </button>
        <CtaButton arrow onClick={onOpen}>
          Open the night
        </CtaButton>
      </section>
    </Film>
  )
}
