import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchRoundGuesses, sealRoundGuess } from '../lib/api'
import type { MemberInfo } from '../lib/api'
import type { SessionRubricEntry } from '../lib/mapping'
import { guessVerdictText, judgeGuess } from '../lib/emptyChair'
import type { GuessSide, RoundGuess, RoundGuesses } from '../lib/emptyChair'
import type { CategoryScores, RubricWeights } from '../lib/scoring'
import { listNames } from '../lib/nightWords'
import { colorForMember } from '../lib/palette'
import { useKeepPlace } from '../hooks/useKeepPlace'
import { Avatar } from './avatars'
import { CtaButton, LockIcon, Problem } from './ui'

/** More empty chairs than this, and you pick whose instead of passing a form for each. */
const FORMS = 2
/** Names to pick from before "All 28". */
const NAMES = 6

function useGuesses(sessionId: string, refreshKey?: number) {
  const [state, setState] = useState<RoundGuesses | null>(null)
  const seq = useRef(0)
  const load = useCallback(async () => {
    const mine = ++seq.current
    try {
      const next = await fetchRoundGuesses(sessionId)
      if (mine === seq.current) setState(next)
    } catch {
      // an extra on the night: without an answer it is simply not there
    }
  }, [sessionId])
  useEffect(() => {
    void load()
    return () => {
      seq.current += 1
    }
  }, [load, refreshKey])
  return [state, load] as const
}

/** On a sealed night: who left a guess about your card. Names, never the guess. */
export function EnvelopeNote({ sessionId, members }: { sessionId: string; members: MemberInfo[] }) {
  const [state] = useGuesses(sessionId)
  if (!state || state.from.length === 0) return null
  const names = state.from.map((id) => members.find((m) => m.userId === id)?.displayName ?? 'Someone')
  return (
    <p className="t-row mt-4 flex items-center gap-3">
      <LockIcon size={24} />
      <span>
        {listNames(names)} left you {names.length === 1 ? 'an envelope' : 'envelopes'}.{' '}
        {names.length === 1 ? 'It opens' : 'They open'} when you lock in.
      </span>
    </p>
  )
}

interface EmptyChairProps {
  sessionId: string
  rubric: SessionRubricEntry[]
  weights: RubricWeights
  /** Locked cards the viewer may see, by member. */
  cards: Map<string, CategoryScores>
  members: MemberInfo[]
  userId: string
  refreshKey?: number
}

/**
 * The Empty Chair: somebody missed the night, so the others each seal a guess
 * about the missing card. It opens the moment that card locks. No tallies.
 */
export function EmptyChair({ sessionId, rubric, weights, cards, members, userId, refreshKey }: EmptyChairProps) {
  const [state, load] = useGuesses(sessionId, refreshKey)
  if (!state) return null
  const nameOf = (id: string) => members.find((m) => m.userId === id)?.displayName ?? 'Someone'
  const labelOf = (key: string) => rubric.find((e) => e.key === key)?.label ?? key
  const open = state.guesses.filter((g) => g.open && cards.has(g.targetId) && cards.has(g.guesserId))
  const targets = [...new Set(open.map((g) => g.targetId))]
    // yours first: it was written to you
    .sort((a, b) => Number(b === userId) - Number(a === userId))
  const sealed = state.guesses.filter((g) => !g.open && g.guesserId === userId)
  // members who have left the group since keep their guesses, not a prompt
  const chairs = state.chairs.filter((id) => members.some((m) => m.userId === id))
  if (targets.length === 0 && sealed.length === 0 && chairs.length === 0) return null

  return (
    <section className="flex flex-col gap-10 pt-11">
      {targets.map((id) => (
        <div key={id}>
          <h2 className="t-h2">{id === userId ? 'They guessed your card.' : `${nameOf(id)}'s card is in.`}</h2>
          <ul className="mt-5 flex flex-col gap-5">
            {open
              .filter((g) => g.targetId === id)
              .map((g) => (
                <OpenGuess
                  key={g.guesserId}
                  guess={g}
                  who={g.guesserId === userId ? 'You' : nameOf(g.guesserId)}
                  member={members.find((m) => m.userId === g.guesserId)}
                  color={colorForMember(members, g.guesserId)}
                  label={labelOf(g.categoryKey)}
                  verdict={guessVerdictText(
                    judgeGuess(g, cards.get(g.targetId)!, cards.get(g.guesserId)!, weights),
                    labelOf(g.categoryKey),
                    g.side,
                  )}
                />
              ))}
          </ul>
        </div>
      ))}
      {chairs.length > FORMS ? (
        <PickAChair chairs={chairs} sessionId={sessionId} rubric={rubric} members={members} nameOf={nameOf} onSealed={load} />
      ) : (
        chairs.map((id) => (
          <GuessForm key={id} sessionId={sessionId} targetId={id} name={nameOf(id)} rubric={rubric} onSealed={load} />
        ))
      )}
      {sealed.map((g) => (
        <div key={g.targetId} className="flex items-start gap-3">
          <LockIcon size={24} className="mt-0.5" />
          <p className="t-body">
            <span className="t-row block">
              Your guess for {nameOf(g.targetId)}: {labelOf(g.categoryKey)} on top, {g.side} overall.
            </span>
            Sealed until {nameOf(g.targetId)} scores it.
          </p>
        </div>
      ))}
    </section>
  )
}

function OpenGuess({
  guess,
  who,
  member,
  color,
  label,
  verdict,
}: {
  guess: RoundGuess
  who: string
  member: MemberInfo | undefined
  color: string
  label: string
  verdict: string
}) {
  return (
    <li className="flex items-start gap-3">
      <Avatar avatarKey={member?.avatarKey} displayName={member?.displayName ?? who} color={color} size={44} />
      <div className="min-w-0">
        <p className="t-h3">{verdict}</p>
        <p className="t-body mt-1">
          {who} guessed {label} on top, {guess.side} overall.
        </p>
      </div>
    </li>
  )
}

/** Half the group missed it: one question, and whose card it is about is the first answer. */
function PickAChair({
  chairs,
  sessionId,
  rubric,
  members,
  nameOf,
  onSealed,
}: {
  chairs: string[]
  sessionId: string
  rubric: SessionRubricEntry[]
  members: MemberInfo[]
  nameOf: (id: string) => string
  onSealed: () => Promise<void>
}) {
  const [picked, setPicked] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const whose = picked !== null && chairs.includes(picked) ? picked : null
  const shown = all ? chairs : chairs.slice(0, NAMES)
  return (
    <div>
      <h2 className="t-h2">{chairs.length} people missed this one. Guess somebody's card.</h2>
      <div role="radiogroup" aria-label="Whose card" className="mt-4 flex flex-wrap gap-2">
        {shown.map((id, i) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={whose === id}
            // "All 28" has just gone, and its place is the first new name's
            autoFocus={all && i === NAMES}
            onClick={() => setPicked(id)}
            className="mp-chip !py-0 !pl-2"
          >
            <Avatar
              avatarKey={members.find((m) => m.userId === id)?.avatarKey}
              displayName={nameOf(id)}
              color={colorForMember(members, id)}
              size={30}
            />
            {nameOf(id)}
          </button>
        ))}
        {!all && chairs.length > NAMES && (
          <button type="button" onClick={() => setAll(true)} className="mp-chip">
            All {chairs.length}
          </button>
        )}
      </div>
      {whose && (
        <div className="mp-rise mt-6">
          <GuessForm key={whose} picked sessionId={sessionId} targetId={whose} name={nameOf(whose)} rubric={rubric} onSealed={onSealed} />
        </div>
      )}
    </div>
  )
}

function GuessForm({
  sessionId,
  targetId,
  name,
  rubric,
  picked = false,
  onSealed,
}: {
  sessionId: string
  targetId: string
  name: string
  rubric: SessionRubricEntry[]
  /** Chosen from the names above, which have said the rest. */
  picked?: boolean
  onSealed: () => Promise<void>
}) {
  const box = useRef<HTMLDivElement>(null)
  useKeepPlace(box)
  const [category, setCategory] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function seal(side: GuessSide) {
    if (!category || busy) return
    setBusy(true)
    setError(null)
    try {
      await sealRoundGuess(sessionId, targetId, category, side)
    } catch {
      setError('Could not seal that. Try again.')
      // they may have scored in the meantime: read the night again either way
    }
    await onSealed()
    setBusy(false)
  }

  return (
    <div ref={box}>
      {!picked && (
        <h2 className="t-h2">
          {name} missed this one. Guess {name}'s card.
        </h2>
      )}
      <p id={`chair-${targetId}`} className={picked ? 't-h3' : 't-body mt-3'}>
        {name}'s top score will be for
      </p>
      <div role="radiogroup" aria-labelledby={`chair-${targetId}`} className="mt-3 flex flex-wrap gap-2">
        {rubric.map((e) => (
          <button
            key={e.key}
            type="button"
            role="radio"
            aria-checked={category === e.key}
            disabled={busy}
            onClick={() => setCategory(e.key)}
            className="mp-chip"
          >
            {e.label}
          </button>
        ))}
      </div>
      {category && (
        <div className="mp-rise mt-6">
          <p className="t-h3">And overall, next to yours?</p>
          <div className="bleed-x mt-3 flex gap-0.5">
            {(['higher', 'lower'] as const).map((side) => (
              <CtaButton key={side} disabled={busy} onClick={() => void seal(side)}>
                {side === 'higher' ? 'Higher' : 'Lower'}
              </CtaButton>
            ))}
          </div>
          <p className="t-small mt-3 text-muted">This seals your guess. {name} sees it after scoring.</p>
        </div>
      )}
      {error && <Problem className="bleed-x mt-3">{error}</Problem>}
    </div>
  )
}
