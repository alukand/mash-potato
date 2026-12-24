import { useState } from 'react'
import { useBackdrop } from '../hooks/useBackdrop'
import { respondToSession } from '../lib/api'
import { genreDef } from '../lib/genres'
import { timeLeft } from '../lib/nightWords'
import type { LiveRound } from '../lib/pulse'
import { Still } from './Film'
import { FitTitle } from './FitTitle'
import { CtaButton, Problem } from './ui'
import { Who } from './Who'

interface RoundHeroProps {
  round: LiveRound
  userId: string
  /** Say which group it is (Home); on the group's own page, that is the page. */
  showGroup?: boolean
  /** The top of the screen: the still runs up behind the clock. */
  top?: boolean
  onOpen: () => void
  /** An RSVP saved: read the round again. */
  onAnswered: () => void | Promise<void>
}

/**
 * A live round: the film, who has locked, and the one thing it needs from you
 * as a band of light under it.
 */
export function RoundHero({ round, userId, showGroup = true, top = false, onOpen, onAnswered }: RoundHeroProps) {
  const { group, session, part, mine, iLocked, allIn, lockedIds, outIds, members, inviter } = round
  const backdrop = useBackdrop(session.titleTmdbId, session.mediaType)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function answer(status: 'in' | 'pass') {
    setBusy(true)
    setFailed(false)
    try {
      await respondToSession(session.id, userId, status)
      await onAnswered()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const facts = [session.titleYear, session.genre && genreDef(session.genre).label.toLowerCase()].filter(Boolean).join(', ')
  const deadline = part.invitedIds.length > 0 ? `Answers close in ${timeLeft(part.windowRemainingMs)}.` : ''
  // one invitation still open, in a group big enough to be asked
  const asked = mine === 'invited' && !iLocked && members.length > 2

  return (
    <section aria-label={`${session.titleName}, live round`} className="bleed-x">
      <button type="button" onClick={onOpen} className="relative block w-full text-left">
        <Still backdropPath={backdrop} posterPath={session.posterPath} className="!absolute inset-0" />
        <span
          className="relative flex flex-col justify-end px-5 pb-4"
          style={{ minHeight: top ? 'calc(362px + env(safe-area-inset-top))' : 300 }}
        >
          <FitTitle as="p" className="mb-4">
            {session.titleName}
          </FitTitle>
          <span className="t-body block">
            {facts && `${facts}. `}
            {inviter} started it{showGroup ? ` in ${group.name}` : ''}.
          </span>
          <Who ids={lockedIds} members={members} userId={userId} locked className="mt-2" />
          <Who ids={outIds} members={members} userId={userId} locked={false} after={deadline} className="mt-2" />
        </span>
      </button>

      {allIn && iLocked ? (
        <CtaButton arrow onClick={onOpen}>
          Reveal the scores
        </CtaButton>
      ) : iLocked ? (
        <CtaButton tone="quiet" arrow onClick={onOpen}>
          Your card is sealed
        </CtaButton>
      ) : mine === 'passed' ? (
        // Only navigates: scoring is what brings you back in.
        <CtaButton tone="quiet" arrow onClick={onOpen}>
          You passed. Score it anyway
        </CtaButton>
      ) : (
        <CtaButton arrow onClick={onOpen}>
          Score it blind
        </CtaButton>
      )}
      {asked && (
        <div className="mt-0.5 flex gap-0.5">
          <CtaButton tone="quiet" size="sm" disabled={busy} onClick={() => void answer('in')} className="flex-1">
            I'm in, not seen it yet
          </CtaButton>
          <CtaButton tone="quiet" size="sm" disabled={busy} onClick={() => void answer('pass')}>
            Pass
          </CtaButton>
        </div>
      )}
      {failed && <Problem>That answer did not save. Try again.</Problem>}
    </section>
  )
}
