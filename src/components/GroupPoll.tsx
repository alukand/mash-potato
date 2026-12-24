import { useState } from 'react'
import { closeGroupPoll, fetchTitleDetail, voteInPoll } from '../lib/api'
import type { GroupInfo, GroupPollInfo, MemberInfo, NewTitle, PollOptionInfo } from '../lib/api'
import { Ask } from './Ask'
import { Faces } from './Faces'
import { GroupInviteSheet } from './GroupInviteSheet'
import { TitleRow } from './TitleRow'
import { Action, CheckIcon, CtaButton, JustWatchCredit, PosterImage, Problem, WhereToWatchLine } from './ui'
import { votesIn } from '../hooks/useGroupPoll'
import { saidWhy } from '../lib/saidWhy'

/** Faces on one option before the rest are counted. */
const FACES = 4

/**
 * What the group watches next, put to the group. While it is open every option
 * is a band that fills as people pick it; closed, it is the pick and the way
 * to start it.
 */
export function GroupPoll({
  group,
  members,
  userId,
  poll,
  pick,
  lit,
  onChanged,
  onOpenNight,
}: {
  group: GroupInfo
  members: MemberInfo[]
  userId: string
  poll: GroupPollInfo
  /** What a closed vote settled on, or null for a tie or no votes at all. */
  pick: PollOptionInfo | null
  /** Nothing above asks for more: starting the pick is the thing to do here. */
  lit: boolean
  /** The vote moved: read it again. */
  onChanged: () => Promise<void>
  onOpenNight: (groupId: string, sessionId: string) => void
}) {
  const isOwner = group.role === 'owner'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Closing a vote is final for the whole group, so it asks first. */
  const [closing, setClosing] = useState(false)
  /** The option just tapped, shown as yours while it saves. */
  const [moving, setMoving] = useState<string | null>(null)
  const [invite, setInvite] = useState<{ title: NewTitle; genreIds: number[] } | null>(null)

  async function run(work: () => Promise<void>, fallback: string) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (err) {
      setError(saidWhy(err, fallback))
    } finally {
      setBusy(false)
      setMoving(null)
    }
  }

  const vote = (optionId: string) => {
    if (busy || optionId === poll.myOptionId) return
    setMoving(optionId)
    void run(async () => {
      await voteInPoll(poll.id, optionId, userId)
      await onChanged()
    }, 'Your vote did not save. Try again.')
  }

  const close = () =>
    void run(async () => {
      await closeGroupPoll(poll.id)
      setClosing(false)
      await onChanged()
    }, 'The vote could not be closed. Try again.')

  const start = (winner: PollOptionInfo) =>
    void run(async () => {
      const genreIds =
        winner.tmdbId === null ? [] : ((await fetchTitleDetail(winner.tmdbId, winner.mediaType))?.genreIds ?? [])
      setInvite({
        title: {
          name: winner.name,
          year: winner.year,
          mediaType: winner.mediaType,
          tmdbId: winner.tmdbId,
          posterPath: winner.posterPath,
        },
        genreIds,
      })
    }, 'The round could not start. Try again.')

  if (poll.status === 'closed') {
    const total = votesIn(poll)
    return (
      <div>
        {pick ? (
          <div className="bleed-x">
            <TitleRow
              posterPath={pick.posterPath}
              name={pick.name}
              note={`Picked with ${pick.voterIds.length} of ${total} ${total === 1 ? 'vote' : 'votes'}`}
              end={<Faces ids={pick.voterIds} members={members} max={FACES} />}
            />
            {isOwner && (
              <CtaButton arrow tone={lit ? 'main' : 'quiet'} disabled={busy} onClick={() => start(pick)} className="mt-0.5">
                {busy ? 'One moment…' : 'Start it'}
              </CtaButton>
            )}
          </div>
        ) : (
          <p className="t-body text-muted">The last vote had no clear pick.</p>
        )}
        {error && <Problem className="bleed-x mt-0.5">{error}</Problem>}
        {invite && (
          <GroupInviteSheet
            groups={[group]}
            userId={userId}
            title={invite.title}
            genreIds={invite.genreIds}
            onStarted={(groupId, sessionId) => {
              setInvite(null)
              onOpenNight(groupId, sessionId)
            }}
            onOpenRound={(groupId, sessionId) => {
              setInvite(null)
              onOpenNight(groupId, sessionId)
            }}
            onClose={() => setInvite(null)}
          />
        )}
      </div>
    )
  }

  const mineId = moving ?? poll.myOptionId
  const votersOf = (o: PollOptionInfo) =>
    moving === null
      ? o.voterIds
      : [...o.voterIds.filter((id) => id !== userId), ...(o.id === moving ? [userId] : [])]

  return (
    <div>
      <ul className="bleed-x flex flex-col gap-0.5">
        {poll.options.map((o) => (
          <li key={o.id}>
            <Ballot
              option={o}
              voterIds={votersOf(o)}
              members={members}
              mine={mineId === o.id}
              onVote={() => vote(o.id)}
            />
          </li>
        ))}
      </ul>
      {error && <Problem className="bleed-x mt-0.5">{error}</Problem>}
      {poll.options.some((o) => o.tmdbId !== null) && <JustWatchCredit className="mt-2" />}
      {isOwner &&
        (closing ? (
          <div className="pt-5">
            <Ask
              question="Close the vote now?"
              note="Whatever leads is the pick, and nobody can change theirs after this."
              yes="Close the vote"
              no="Keep it open"
              busy={busy}
              onYes={close}
              onNo={() => setClosing(false)}
            />
          </div>
        ) : (
          <Action onClick={() => setClosing(true)}>Close the vote</Action>
        ))}
    </div>
  )
}

/** One option: a band that fills by the share of the group that wants it. Yours is the lit one. */
function Ballot({
  option: o,
  voterIds,
  members,
  mine,
  onVote,
}: {
  option: PollOptionInfo
  voterIds: string[]
  members: MemberInfo[]
  mine: boolean
  onVote: () => void
}) {
  const share = Math.min(1, voterIds.length / Math.max(1, members.length))
  const kind = [o.year, o.mediaType === 'movie' ? 'film' : 'show'].filter(Boolean).join(', ')
  return (
    <button
      type="button"
      aria-pressed={mine}
      onClick={onVote}
      className={`mp-poster-button relative flex min-h-[90px] w-full items-stretch text-left transition-colors ${
        mine ? 'mp-up' : 'bg-surface active:bg-surface-2'
      }`}
    >
      <PosterImage path={o.posterPath} name={o.name} className="w-[60px] shrink-0" />
      <span
        aria-hidden
        className="absolute inset-y-0 left-[60px] bg-surface-2 transition-[width] duration-300"
        style={{ width: `calc((100% - 60px) * ${share})` }}
      />
      <span className="relative min-w-0 flex-1 self-center py-3 pl-4">
        <span className="t-h3 block break-words">{o.name}</span>
        <span className={`t-small mt-1 block ${mine ? '!font-bold' : 'text-muted'}`}>{mine ? 'Your vote' : kind}</span>
        {/* Whether anyone can put it on tonight should be able to swing the
            vote, so it is on the ballot. */}
        <WhereToWatchLine tmdbId={o.tmdbId} mediaType={o.mediaType} className="mt-1.5" />
      </span>
      <span className="relative flex shrink-0 items-center gap-2.5 pl-3 pr-5">
        <span className="sr-only">
          {voterIds.length} {voterIds.length === 1 ? 'vote' : 'votes'}
        </span>
        <Faces ids={voterIds} members={members} max={FACES} />
        {voterIds.length > FACES && (
          <span aria-hidden className="t-small">
            +{voterIds.length - FACES}
          </span>
        )}
        {mine && <CheckIcon size={26} />}
      </span>
    </button>
  )
}
