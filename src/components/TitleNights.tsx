import { useState } from 'react'
import type { TitleHistoryEntry } from '../lib/api'
import { weightsFromRubric } from '../lib/mapping'
import { nightWhen } from '../lib/nightWords'
import { revealHeadline } from '../lib/revealHeadline'
import { analyze, formatScore } from '../lib/scoring'
import { Film } from './Film'
import { Headline } from './Headline'
import { Action, LockIcon } from './ui'

/** With more than one night over this, the rest wait behind a word: the way to score it stays on the first screen. */
const FIRST = 2

interface TitleNightsProps {
  /** Newest first, as the server sends it. */
  history: TitleHistoryEntry[]
  posterPath: string | null
  onOpen: (groupId: string, sessionId: string) => void
}

/**
 * The nights your groups had with this film, lit, because you were there. One
 * that went ahead without your card stays dark: its scores are sealed for you,
 * and `scorecards` comes back empty until yours is locked.
 */
export function TitleNights({ history, posterPath, onOpen }: TitleNightsProps) {
  const [all, setAll] = useState(false)
  if (history.length === 0) return null

  const nights = history.map((entry, i) => {
    const rubric = entry.rubric
    const { mashed, mostUnited, mostContested } = analyze(
      rubric.map((e) => e.key),
      entry.scorecards,
      weightsFromRubric(rubric),
    )
    const labelFor = (key: string) => rubric.find((e) => e.key === key)?.label ?? key
    return {
      entry,
      mashed,
      headline: mashed !== null && mostUnited && mostContested ? revealHeadline(mostUnited, mostContested, labelFor) : null,
      // A newer reveal from the same group above this one means the group
      // re-rated: this night is history, not the current verdict.
      rerated: history.slice(0, i).some((h) => h.groupId === entry.groupId),
    }
  })
  // The mean of the LATEST Mashed per group you can see (re-rated nights count
  // once; sealed rounds stay out until you score them). Only worth saying once
  // two or more groups have weighed in.
  const current = nights.flatMap((n) => (n.rerated || n.mashed === null ? [] : [n.mashed]))
  const combined = current.length > 1 ? current.reduce((sum, m) => sum + m, 0) / current.length : null
  const shown = all || nights.length <= FIRST + 1 ? nights : nights.slice(0, FIRST)

  return (
    <section aria-label="Your groups' nights with it">
      <ul className="bleed-x flex flex-col gap-0.5">
        {shown.map(({ entry, mashed, headline, rerated }) => {
          const when = `${entry.revealedAt ? `${nightWhen(entry.revealedAt)} in ` : ''}${entry.groupName}`
          const open = () => onOpen(entry.groupId, entry.sessionId)
          return (
            <li key={entry.sessionId}>
              {mashed === null ? (
                <button
                  type="button"
                  onClick={open}
                  className="flex min-h-[92px] w-full items-center gap-4 bg-surface px-5 py-3.5 text-left active:bg-surface-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="t-small block text-muted">{when}</span>
                    <span className="t-row mt-1 block">They went ahead without your card. Score it to see theirs.</span>
                  </span>
                  <LockIcon size={28} />
                </button>
              ) : (
                <Film posterPath={posterPath}>
                  <button
                    type="button"
                    onClick={open}
                    className={`flex w-full items-center gap-4 px-5 text-left active:bg-surface ${rerated ? 'min-h-[78px] py-2.5' : 'min-h-[116px] py-3.5'}`}
                  >
                    <span className="min-w-0 flex-1 self-start">
                      <span className="t-small block">{when}</span>
                      <span className="t-row mt-1.5 block">
                        {rerated ? 'An earlier round.' : <Headline>{headline ?? 'One card so far.'}</Headline>}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      {/* its tight tracking would hang it past the margin the arrow below stands on */}
                      <span className="t-mash block" style={{ fontSize: rerated ? 46 : 76, marginRight: '.04em' }}>
                        {formatScore(mashed)}
                      </span>
                      <span className={`t-small block font-bold ${rerated ? 'mt-1.5' : 'mt-2.5'}`}>Mashed</span>
                    </span>
                  </button>
                </Film>
              )}
            </li>
          )
        })}
      </ul>
      {combined !== null && (
        <p className="t-body mt-3">
          Put together, your {current.length} groups gave it {formatScore(combined)}.
        </p>
      )}
      {shown.length < nights.length && (
        <Action icon={null} onClick={() => setAll(true)}>
          All {nights.length} nights
        </Action>
      )}
    </section>
  )
}
