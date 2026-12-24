import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  castRoundVote,
  fetchRoundGames,
  fetchTermsAccepted,
  reportRoundPost,
  saveFightArgument,
  saveRoundTake,
} from '../lib/api'
import type { MemberInfo } from '../lib/api'
import {
  ARGUMENT_MAX,
  TAKE_MAX,
  fightVerdict,
  gamesInPlay,
  myCorner,
  opponentCorner,
  untilLabel,
} from '../lib/roundGames'
import type { FightSide, RoundFight, RoundGames as Games, RoundTake, RoundTakes, TakesMode } from '../lib/roundGames'
import { colorForMember } from '../lib/palette'
import { Ask } from './Ask'
import { Avatar } from './avatars'
import { Film } from './Film'
import { Action, CheckIcon, Chip, CtaButton, Problem, SectionTitle, fieldClass } from './ui'
import { HouseRulesSheet } from './HouseRulesSheet'
import { saidWhy } from '../lib/saidWhy'

// The round's games, on its Reveal (20261003120000): the fight over the
// biggest split, then the best take. What shows is what round_game_state
// returns for THIS viewer; the server decides every seal, every window and
// every result, so nothing here infers one.

interface RoundGamesProps {
  sessionId: string
  /** The night's film: the fight is a dark block in its colour. */
  posterPath: string | null
  members: MemberInfo[]
  userId: string
  /** Bumps whenever the panel reloads, so a realtime ping refreshes the games. */
  refreshKey: number
  /** A game just closed: the trophy shelf has news. */
  onSettled?: () => void
}

export function RoundGames({ sessionId, posterPath, members, userId, refreshKey, onSettled }: RoundGamesProps) {
  const [games, setGames] = useState<Games | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [termsAccepted, setTermsAccepted] = useState<boolean | null>(null)
  // The post waiting behind the house rules, run once they are agreed.
  const [pendingPost, setPendingPost] = useState<(() => void) | null>(null)
  const settledRef = useRef(onSettled)
  const wasInPlay = useRef<boolean | null>(null)
  useEffect(() => {
    settledRef.current = onSettled
  }, [onSettled])

  const load = useCallback(async () => {
    try {
      const g = await fetchRoundGames(sessionId)
      setGames(g)
      setError(null)
      const inPlay = gamesInPlay(g)
      if (wasInPlay.current === true && !inPlay) settledRef.current?.()
      wasInPlay.current = inPlay
    } catch (err) {
      setError(saidWhy(err, 'The games could not load.'))
    }
  }, [sessionId])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  useEffect(() => {
    let stale = false
    fetchTermsAccepted(userId)
      .then((ok) => !stale && setTermsAccepted(ok))
      .catch(() => !stale && setTermsAccepted(null))
    return () => {
      stale = true
    }
  }, [userId])

  // The clocks tick, and a game in play refreshes: votes and arguments land
  // without a reload. Realtime pings cover the big moments; this covers the
  // "3 of 5 voted" in between.
  const inPlay = gamesInPlay(games)
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now())
      if (inPlay && document.visibilityState === 'visible') void load()
    }, 30_000)
    return () => clearInterval(id)
  }, [inPlay, load])

  const nameFor = (id: string) =>
    id === userId ? 'You' : (members.find((m) => m.userId === id)?.displayName ?? 'A former member')

  /** Run a post now, or after the house rules if they were never agreed. */
  const withTerms = (post: () => void) => {
    if (termsAccepted === false) setPendingPost(() => post)
    else post()
  }

  if (error && !games) {
    return (
      <Problem className="bleed-x mt-6" onRetry={() => void load()}>
        {error}
      </Problem>
    )
  }
  if (!games || games.sealed) return null
  // A round nobody wrote for, once nobody can (blind takes are due before the
  // reveal), has no contest and never will: no section, not a vote on nothing.
  const over = games.takes !== null && games.takes.entries.length === 0 && (games.takesMode === 'blind' || games.takes.closed)
  const takes = over ? null : games.takes
  if (!games.fight && !takes) return null

  return (
    <>
      {games.fight && (
        <FightCard
          key={`fight:${sessionId}`}
          fight={games.fight}
          posterPath={posterPath}
          sessionId={sessionId}
          members={members}
          userId={userId}
          now={now}
          nameFor={nameFor}
          onChanged={load}
          withTerms={withTerms}
        />
      )}
      {takes && (
        <TakesSection
          key={`takes:${sessionId}`}
          takes={takes}
          takesMode={games.takesMode}
          sessionId={sessionId}
          members={members}
          now={now}
          nameFor={nameFor}
          onChanged={load}
          withTerms={withTerms}
        />
      )}
      {pendingPost && (
        <HouseRulesSheet
          onAgreed={() => {
            setTermsAccepted(true)
            const post = pendingPost
            setPendingPost(null)
            post()
          }}
          onClose={() => setPendingPost(null)}
        />
      )}
    </>
  )
}

// ---- shared pieces ---------------------------------------------------------------

/** Report, and the question it asks first. */
function ReportButton({ postId, what }: { postId: string; what: string }) {
  const [state, setState] = useState<'idle' | 'asking' | 'busy' | 'done'>('idle')
  const [error, setError] = useState<string | null>(null)
  async function report() {
    setState('busy')
    setError(null)
    try {
      await reportRoundPost(postId, null)
      setState('done')
    } catch (err) {
      setError(saidWhy(err, 'It could not be reported. Try again.'))
      setState('asking')
    }
  }
  if (state === 'done') {
    return (
      <p role="status" className="t-small mt-2 text-muted">
        Reported. It goes to review.
      </p>
    )
  }
  if (state === 'idle') {
    return (
      <button type="button" onClick={() => setState('asking')} className="t-small min-h-11 pr-3 text-muted">
        Report
      </button>
    )
  }
  return (
    // out from beside the face (Said), to the full width every question gets
    <div className="-ml-14 mt-3 grow basis-full">
      <Ask
        question={`Report this ${what}?`}
        note="It goes to review. Three reports hide it until someone has looked."
        yes="Report it"
        no="Go back"
        busy={state === 'busy'}
        busyLabel="Reporting…"
        onYes={() => void report()}
        onNo={() => {
          setError(null)
          setState('idle')
        }}
      />
      {error && <Problem className="bleed-x">{error}</Problem>}
    </div>
  )
}

function Composer({
  id,
  label,
  value,
  max,
  placeholder,
  busy,
  error,
  cta,
  onChange,
  onSubmit,
  onCancel,
  note,
}: {
  id: string
  label: string
  value: string
  max: number
  placeholder: string
  busy: boolean
  error: string | null
  cta: string
  onChange: (value: string) => void
  onSubmit: () => void
  onCancel?: () => void
  note?: ReactNode
}) {
  return (
    <div className="mt-6">
      <label htmlFor={id} className="t-h3 mb-3 block">
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        maxLength={max}
        value={value}
        disabled={busy}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`${fieldClass} resize-none`}
      />
      <div className="t-small mt-1.5 flex items-start justify-between gap-3 text-muted">
        <div className="min-w-0">{note}</div>
        <span className="shrink-0">
          {value.length}/{max}
        </span>
      </div>
      {error && <Problem className="bleed-x mt-3">{error}</Problem>}
      <div className="bleed-x mt-3 flex gap-0.5">
        {onCancel && (
          <CtaButton tone="quiet" onClick={onCancel} disabled={busy}>
            Cancel
          </CtaButton>
        )}
        <CtaButton onClick={onSubmit} disabled={busy || value.trim().length === 0}>
          {cta}
        </CtaButton>
      </div>
    </div>
  )
}

/** Somebody's words under their face, the way every quote on the night is set. */
function Said({
  id,
  members,
  name,
  quote,
  aside,
  children,
}: {
  id: string
  members: MemberInfo[]
  name: string
  quote: string
  /** "3 votes", "Won the fight". */
  aside?: string
  children?: ReactNode
}) {
  const member = members.find((m) => m.userId === id)
  return (
    <figure className="flex items-start gap-3">
      <Avatar
        avatarKey={member?.avatarKey}
        displayName={member?.displayName ?? name}
        color={colorForMember(members, id)}
        size={44}
      />
      <div className="min-w-0 flex-1">
        <blockquote className="t-h3 whitespace-pre-line break-words font-semibold" style={{ lineHeight: 1.16 }}>
          {quote}
        </blockquote>
        <figcaption className="t-small mt-1.5">
          {name}
          {aside && <span className="font-bold">, {aside}</span>}
        </figcaption>
        {children}
      </div>
    </figure>
  )
}

const votesText = (n: number | null) => (n === null ? '' : `${n} ${n === 1 ? 'vote' : 'votes'}`)

// ---- the fight ------------------------------------------------------------------

function FightCard({
  fight,
  posterPath,
  sessionId,
  members,
  userId,
  now,
  nameFor,
  onChanged,
  withTerms,
}: {
  fight: RoundFight
  posterPath: string | null
  sessionId: string
  members: MemberInfo[]
  userId: string
  now: number
  nameFor: (id: string) => string
  onChanged: () => Promise<void>
  withTerms: (post: () => void) => void
}) {
  const mine = myCorner(fight)
  const theirs = opponentCorner(fight)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  async function post() {
    setBusy(true)
    setActionError(null)
    try {
      await saveFightArgument(sessionId, draft)
      setEditing(false)
      await onChanged()
    } catch (err) {
      setActionError(saidWhy(err, 'Your argument did not post. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  async function vote(choice: string | null) {
    setBusy(true)
    setActionError(null)
    try {
      await castRoundVote(sessionId, 'fight', choice)
      await onChanged()
    } catch (err) {
      setActionError(saidWhy(err, 'Your vote did not save. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  const name = (id: string) => nameFor(id)
  const isWinner = (side: FightSide) => fight.outcome === 'win' && fight.winnerId === side.memberId

  const corner = (side: FightSide) => {
    const member = members.find((m) => m.userId === side.memberId)
    return (
      <div className="flex min-w-0 items-end gap-2.5">
        <span className="t-num -ml-1 block leading-[.74]" style={{ fontSize: 132 }}>
          {side.score}
        </span>
        <span className="min-w-0">
          <Avatar
            avatarKey={member?.avatarKey}
            displayName={member?.displayName ?? name(side.memberId)}
            color={colorForMember(members, side.memberId)}
            size={44}
          />
          <span className="t-row mt-1.5 block truncate leading-none">{name(side.memberId)}</span>
        </span>
      </div>
    )
  }

  const argumentBlock = (side: FightSide) => {
    const who = name(side.memberId)
    if (side.argument !== null) {
      return (
        <Said
          key={side.memberId}
          id={side.memberId}
          members={members}
          name={who}
          quote={side.argument}
          aside={[isWinner(side) && 'won the fight', votesText(side.votes)].filter(Boolean).join(', ')}
        >
          {side.memberId !== userId && side.postId && fight.phase !== 'arguing' && (
            <ReportButton postId={side.postId} what="argument" />
          )}
        </Said>
      )
    }
    return (
      <p key={side.memberId} className="t-body">
        {side.hidden
          ? `${who === 'You' ? 'Your' : `${who}'s`} argument is hidden.`
          : side.argued
            ? `${who} made a case. It drops when both are in.`
            : `${who === 'You' ? "You haven't" : `${who} hasn't`} made a case${fight.phase === 'closed' ? '.' : ' yet.'}`}
      </p>
    )
  }

  // A clock that ran out reads "closed" until the server's next answer, and
  // that word never follows "in".
  const due = untilLabel(fight.argumentsDue, now)
  const dueLine = due === 'closed' ? 'Arguments are closing now.' : `Arguments close in ${due}.`
  const bell = fight.closesAt ? untilLabel(fight.closesAt, now) : null
  const bellLine =
    bell === null ? '' : bell === 'closed' ? '; the bell is ringing now' : `; the bell rings in ${bell}`

  let body: ReactNode
  if (fight.phase === 'arguing' && mine && theirs) {
    const composing = !mine.argued || editing
    body = composing ? (
      <Composer
        id={`fight-${sessionId}`}
        label="Your argument"
        value={draft}
        max={ARGUMENT_MAX}
        placeholder={`Why a ${mine.score} for ${fight.categoryLabel}? One shot, so make it count.`}
        busy={busy}
        error={actionError}
        cta={busy ? 'Posting…' : mine.argued ? 'Save my argument' : 'Make my case'}
        onChange={setDraft}
        onSubmit={() => withTerms(() => void post())}
        onCancel={editing ? () => setEditing(false) : undefined}
        note={
          theirs.argued
            ? `${name(theirs.memberId)} has made theirs. Yours drops both and opens the judging. ${dueLine}`
            : `Sealed until ${name(theirs.memberId)} makes theirs. ${dueLine}`
        }
      />
    ) : (
      <>
        <div className="mt-6">{argumentBlock(mine)}</div>
        <p className="t-body mt-4">
          Sealed until {name(theirs.memberId)} answers. You can still edit yours until then.
        </p>
        <Action
          onClick={() => {
            setDraft(mine.argument ?? '')
            setEditing(true)
          }}
        >
          Edit my argument
        </Action>
      </>
    )
  } else if (fight.phase === 'arguing') {
    const first = [fight.high, fight.low].find((s) => s.argued)
    const other = first === fight.high ? fight.low : fight.high
    body = (
      <div className="mt-6">
        {[fight.high, fight.low].filter((s) => s.hidden).map(argumentBlock)}
        <p className="t-body">
          {first
            ? `${name(first.memberId)} made a case. It drops when ${name(other.memberId)} answers.`
            : `${name(fight.high.memberId)} and ${name(fight.low.memberId)} get one argument each. Judging opens when both are in.`}{' '}
          {dueLine}
        </p>
      </div>
    )
  } else {
    body = (
      <>
        <div className="mt-6 flex flex-col gap-5">
          {argumentBlock(fight.high)}
          {argumentBlock(fight.low)}
        </div>
        {fight.phase === 'judging' && fight.me === 'judge' && (
          <>
            <div className="bleed-x mt-6 flex gap-0.5" role="group" aria-label="Who won the fight?">
              {[fight.high, fight.low].map((side) => {
                const on = fight.myVote === side.memberId
                return (
                  <button
                    key={side.memberId}
                    type="button"
                    aria-pressed={on}
                    disabled={busy}
                    onClick={() => void vote(on ? null : side.memberId)}
                    data-tone={on ? 'main' : 'quiet'}
                    className="mp-btn"
                  >
                    <span className="min-w-0 truncate">{name(side.memberId)} wins</span>
                    {on && <CheckIcon />}
                  </button>
                )
              })}
            </div>
            <p className="t-small mt-3 text-muted">
              {fight.myVote === null && fight.judges - fight.voted === 1
                ? 'Yours is the last vote, so it rings the bell: the result is final.'
                : `Votes stay sealed until the bell, and you can switch until then. ${fight.voted} of ${fight.judges} judges have voted${bellLine}.`}
            </p>
          </>
        )}
        {fight.phase === 'judging' && fight.me !== 'judge' && (
          <p className="t-body mt-4 text-muted">
            {fight.me === 'watcher' ? 'You can watch this fight, but not judge it. ' : 'The group is judging. '}
            {fight.voted} of {fight.judges} {fight.judges === 1 ? 'judge has' : 'judges have'} voted
            {bellLine}.
          </p>
        )}
        {fight.phase === 'closed' && <p className="t-h2 mt-6">{fightVerdict(fight, name)}</p>}
        {actionError && <Problem className="bleed-x mt-3">{actionError}</Problem>}
      </>
    )
  }

  return (
    <Film posterPath={posterPath} lights="down" className="bleed-x mt-11 px-5 pb-7 pt-7">
      <SectionTitle
        // Only the rule in force, and none once it is decided.
        note={
          fight.phase === 'arguing'
            ? 'The top and bottom scores make their case.'
            : fight.phase === 'judging'
              ? 'Everyone else who played picks the winner.'
              : undefined
        }
      >
        The {fight.categoryLabel} fight
      </SectionTitle>
      <div className="mt-7 flex items-end justify-between gap-4">
        {corner(fight.high)}
        {corner(fight.low)}
      </div>
      {body}
    </Film>
  )
}

// ---- the best take ------------------------------------------------------------------

function TakesSection({
  takes,
  takesMode,
  sessionId,
  members,
  now,
  nameFor,
  onChanged,
  withTerms,
}: {
  takes: RoundTakes
  takesMode: TakesMode
  sessionId: string
  members: MemberInfo[]
  now: number
  nameFor: (id: string) => string
  onChanged: () => Promise<void>
  withTerms: (post: () => void) => void
}) {
  const myEntry = takes.entries.find((e) => e.mine) ?? null
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  async function post() {
    setBusy(true)
    setActionError(null)
    try {
      await saveRoundTake(sessionId, draft)
      setEditing(false)
      setDraft('')
      await onChanged()
    } catch (err) {
      setActionError(saidWhy(err, 'Your take did not post. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  async function vote(choice: string | null) {
    setBusy(true)
    setActionError(null)
    try {
      await castRoundVote(sessionId, 'take', choice)
      await onChanged()
    } catch (err) {
      setActionError(saidWhy(err, 'Your vote did not save. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  const winners = takes.entries.filter((e) => e.winner)
  // Blind takes were due before the reveal, so a lone one stays alone: there
  // is no vote to time, to cast or to close.
  const loneBlind = takesMode === 'blind' && takes.entries.length === 1 && winners.length === 0
  const closes = untilLabel(takes.closesAt, now)
  const aside = loneBlind
    ? null
    : takes.closed
      ? 'Voting closed'
      : closes === 'closed'
        ? 'Voting is closing'
        : `Votes close in ${closes}`

  const entry = (e: RoundTake) => {
    const on = takes.myVote === e.authorId
    return (
      <li key={e.postId}>
        <Said
          id={e.authorId}
          members={members}
          name={nameFor(e.authorId)}
          quote={e.body}
          aside={[e.winner && 'best take', votesText(e.votes)].filter(Boolean).join(', ')}
        >
          {e.hidden && (
            <Problem className="mt-2">Hidden from the group while a moderator reviews it.</Problem>
          )}
          {!e.mine && (
            <div className="mt-2 flex flex-wrap items-center gap-x-4">
              {takes.canVote && !loneBlind && (
                <Chip on={on} disabled={busy} onClick={() => void vote(on ? null : e.authorId)}>
                  {on && <CheckIcon size={16} />}
                  {on ? 'Your pick' : 'Pick as best'}
                </Chip>
              )}
              <ReportButton postId={e.postId} what="take" />
            </div>
          )}
        </Said>
      </li>
    )
  }

  const voteLine = takes.closed
    ? winners.length > 0
      ? winners.length === 1
        ? `${nameFor(winners[0].authorId) === 'You' ? 'Yours' : `${nameFor(winners[0].authorId)}'s`} was the best take.`
        : 'A tie: the best take is shared.'
      : takes.entries.length < 2
        ? 'One take is not a contest, so nobody won this one.'
        : 'No votes, so no winner this time.'
    : takes.entries.length < 2
      ? takesMode === 'after'
        ? 'Voting starts once two takes are in.'
        : 'One take is not a contest, so there is no vote this round.'
      : takesMode === 'blind' && takes.myVote === null && takes.eligible - takes.voted === 1
        ? `${takes.voted} of ${takes.eligible} have voted. Yours is the last vote, so it closes the vote.`
        : `${takes.voted} of ${takes.eligible} have voted. Votes stay sealed until it closes, and you can switch yours until then.`
  const footer = loneBlind ? 'Only one take this round, so there was no vote.' : voteLine

  const showComposer = takes.canWrite && (!myEntry || editing)

  return (
    <section className="pt-11">
      <SectionTitle note={aside ?? undefined} className="!mb-5">
        Best take
      </SectionTitle>
      {takes.entries.length > 0 ? (
        <ul className="flex flex-col gap-6">{takes.entries.map(entry)}</ul>
      ) : (
        <p className="t-body">
          {takesMode === 'after' && takes.canWrite
            ? 'No takes yet. Write the first one and the group votes on the best.'
            : 'Nobody wrote a take this round.'}
        </p>
      )}
      <p className="t-small mt-4 text-muted">{footer}</p>
      {showComposer && (
        <Composer
          id={`take-${sessionId}`}
          label={myEntry ? 'Edit your take' : 'Your take'}
          value={draft}
          max={TAKE_MAX}
          placeholder="What did everyone else miss? The group votes on the best take."
          busy={busy}
          error={actionError}
          cta={busy ? 'Posting…' : myEntry ? 'Save my take' : 'Post my take'}
          onChange={setDraft}
          onSubmit={() => withTerms(() => void post())}
          onCancel={editing ? () => setEditing(false) : undefined}
          note="Once someone votes for it, it stays as it is."
        />
      )}
      {takes.canWrite && myEntry && !editing && (
        <Action
          onClick={() => {
            setDraft(myEntry.body)
            setEditing(true)
          }}
        >
          Edit my take
        </Action>
      )}
      {!showComposer && actionError && <Problem className="bleed-x mt-3">{actionError}</Problem>}
    </section>
  )
}
