import { useState } from 'react'
import type { NightTogether } from '../lib/api'
import { CLASH_GAP, MIN_NIGHTS_FOR_A_CLAIM, closenessWord, nightsApart, pairAgreement, whereTheyMeet } from '../lib/affinity'
import { formatScore } from '../lib/scoring'
import { Avatar } from './avatars'
import { Action, Chevron, PosterImage } from './ui'

interface Person {
  userId: string
  name: string
  avatarKey: string | null
  color: string
}

const CAP = 4

/**
 * You and one other person, over every night you both scored: how close you
 * sit, and the films you split on, widest first. Each film is a band from your
 * number to theirs on the 1 to 10 line, so a long dark one is a real argument
 * and a short one is a nod. Both of you were at every night in it, so the
 * lights are up.
 */
export function YouTwo({
  nights,
  me,
  them,
  onOpenNight,
}: {
  nights: NightTogether[]
  me: Person
  them: Person
  onOpenNight: (groupId: string, sessionId: string) => void
}) {
  const [all, setAll] = useState(false)
  const agreement = pairAgreement(nights, me.userId, them.userId)
  const rows = nightsApart(nights, me.userId, them.userId)
  if (rows.length === 0) return null
  const claim = agreement.meanGap !== null && agreement.nights >= MIN_NIGHTS_FOR_A_CLAIM
  return (
    <section className="mp-up bleed pb-3 pt-7">
      <h2 className="t-h2">{claim ? `${closenessWord(agreement.meanGap ?? 0)}.` : `You and ${them.name}`}</h2>
      <p className="t-body mb-5 mt-1.5">
        {claim
          ? `You and ${them.name} land ${formatScore(agreement.meanGap)} points apart, over ${agreement.nights} nights. ${whereTheyMeet(agreement)}`
          : `${rows.length === 1 ? 'One night' : `${rows.length} nights`} together so far. After ${MIN_NIGHTS_FOR_A_CLAIM}, this can say how close you are.`}
      </p>
      <ul className="bleed-x flex flex-col gap-0.5">
        {(all ? rows : rows.slice(0, CAP)).map(({ night, a, b, gap }) => {
          const ends = [
            { who: me, score: a },
            { who: them, score: b },
          ].sort((x, y) => x.score - y.score)
          const from = ((ends[0].score - 1) / 9) * 100
          return (
            <li key={night.sessionId}>
              <button
                type="button"
                onClick={() => onOpenNight(night.groupId, night.sessionId)}
                aria-label={`${night.titleName}. You ${formatScore(a)}, ${them.name} ${formatScore(b)}. Open the night`}
                className="mp-poster-button flex w-full bg-surface text-left active:bg-surface-2"
              >
                <PosterImage path={night.posterPath} name={night.titleName} className="h-[102px] w-[68px] shrink-0" />
                <span className="flex min-w-0 flex-1 flex-col justify-between">
                  <span className="t-row truncate pl-4 pr-5 pt-2.5">{night.titleName}</span>
                  <span
                    className={`flex items-end justify-between px-1.5 pb-1.5 pt-1.5 ${gap >= CLASH_GAP ? 'bg-dim text-light' : ''}`}
                    // the band's true place on the line, but never too short for two faces
                    style={{ marginLeft: `min(${from}%, 100% - 76px)`, width: `max(76px, ${(gap / 9) * 100}%)` }}
                  >
                    {ends.map(({ who, score }) => (
                      <span key={who.userId} className="flex flex-col items-center gap-1">
                        <Avatar avatarKey={who.avatarKey} displayName={who.name} color={who.color} size={26} />
                        <span className="t-num" style={{ fontSize: 18, fontWeight: 650 }}>
                          {formatScore(score)}
                        </span>
                      </span>
                    ))}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {rows.length > CAP && (
        <Action expanded={all} icon={<Chevron open={all} />} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `All ${rows.length} nights`}
        </Action>
      )}
    </section>
  )
}
