import { useEffect, useRef, useState } from 'react'
import { createPlaylist, fetchGroupPlaylists } from '../lib/api'
import type { GroupInfo, MemberInfo, PlaylistSummary, PollOptionInfo } from '../lib/api'
import { GroupPoll } from './GroupPoll'
import { PlaylistCard } from './PlaylistCard'
import { VoteBuilder } from './VoteBuilder'
import { Action, CloseIcon, CtaButton, PlusIcon, Problem, SectionTitle, fieldClass } from './ui'
import { votesIn } from '../hooks/useGroupPoll'
import type { GroupVote } from '../hooks/useGroupPoll'

/**
 * What the group watches next: the vote while there is one, the lists everyone
 * adds to, and the way to put them to the group.
 */
export function GroupNext({
  group,
  members,
  userId,
  vote,
  pick,
  pickDone,
  lit,
  building,
  onBuild,
  onOpenPlaylist,
  onOpenNight,
}: {
  group: GroupInfo
  members: MemberInfo[]
  userId: string
  vote: GroupVote
  /** What a closed vote settled on. */
  pick: PollOptionInfo | null
  /** A round on the pick has begun, so the vote is over in every sense. */
  pickDone: boolean
  /** No round is on: the one light band on the page may be in here. */
  lit: boolean
  /** The owner is lining up a vote. */
  building: boolean
  onBuild: (building: boolean) => void
  onOpenPlaylist: (playlistId: string) => void
  onOpenNight: (groupId: string, sessionId: string) => void
}) {
  const isOwner = group.role === 'owner'
  const [lists, setLists] = useState<PlaylistSummary[] | null>(null)
  const [listsFailed, setListsFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [naming, setNaming] = useState(false)

  useEffect(() => {
    let cancelled = false
    setListsFailed(false)
    fetchGroupPlaylists(group.id)
      .then((found) => !cancelled && setLists(found))
      .catch(() => !cancelled && setListsFailed(true))
    return () => {
      cancelled = true
    }
  }, [group.id, attempt])

  const poll = pickDone ? null : vote.poll
  const open = poll?.status === 'open'
  const voted = open ? votesIn(poll) : 0
  // An answer that came and held nothing. Alone in a new group a vote has
  // nobody to ask, so a list is the one way to begin.
  const empty = lists !== null && lists.length === 0
  // The vote did not load, so there may be one: neither "nothing" nor the
  // offer of another would be honest.
  const unknown = poll === undefined || (vote.failed && poll === null)
  const nothing = empty && !poll && !unknown && !building
  const mayVote = isOwner && !unknown && !open && !building && !(empty && members.length < 2)

  return (
    <section>
      <SectionTitle
        note={
          open
            ? `${voted} of ${members.length} ${members.length === 1 ? 'has' : 'have'} voted. ${poll.myOptionId ? 'You can still change yours.' : 'Tap the one you want.'}`
            : nothing
              ? 'Nothing lined up yet. Start a list, and everyone here can add to it.'
              : undefined
        }
      >
        Next up
      </SectionTitle>

      {vote.failed && !poll && (
        <Problem className="bleed-x mb-0.5" onRetry={() => void vote.load()}>
          Could not load the vote.
        </Problem>
      )}
      {poll && (
        <div className={empty ? 'mb-1' : 'mb-6'}>
          <GroupPoll
            group={group}
            members={members}
            userId={userId}
            poll={poll}
            pick={pick}
            lit={lit && !building}
            onChanged={vote.load}
            onOpenNight={onOpenNight}
          />
        </div>
      )}

      {listsFailed && lists === null && (
        <Problem className="bleed-x" onRetry={() => setAttempt((n) => n + 1)}>
          Could not load the lists.
        </Problem>
      )}
      {lists === null && !listsFailed && <div aria-hidden className="bleed-x mp-skeleton h-[78px]" />}
      {lists !== null && lists.length > 0 && (
        <ul className="bleed-x flex flex-col gap-0.5">
          {lists.map((l) => (
            <li key={l.id}>
              <PlaylistCard
                name={l.name}
                itemCount={l.itemCount}
                posters={l.posters}
                description={l.description}
                onOpen={() => onOpenPlaylist(l.id)}
              />
            </li>
          ))}
        </ul>
      )}

      {lists !== null && (
        <div className="pt-1">
          <Action expanded={naming} icon={naming ? <CloseIcon /> : <PlusIcon />} onClick={() => setNaming(!naming)}>
            New list
          </Action>
          {naming && (
            <NewList
              userId={userId}
              groupId={group.id}
              onMade={() => {
                setNaming(false)
                setAttempt((n) => n + 1)
              }}
            />
          )}
        </div>
      )}
      {mayVote && <Action onClick={() => onBuild(true)}>Put it to a vote</Action>}
      {building && (
        <VoteBuilder
          groupId={group.id}
          lit={lit}
          onOpened={async () => {
            await vote.load()
            onBuild(false)
          }}
          onClose={() => onBuild(false)}
        />
      )}
    </section>
  )
}

/** A name is all a list needs to exist. */
function NewList({ userId, groupId, onMade }: { userId: string; groupId: string; onMade: () => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  // Enter in the field lands here too, twice if you are quick: the disabled
  // band cannot guard that, and a second tap must not make a second list.
  const making = useRef(false)

  async function make() {
    if (making.current || name.trim().length === 0) return
    making.current = true
    setBusy(true)
    setFailed(false)
    try {
      await createPlaylist(userId, name.trim(), groupId)
      onMade()
    } catch {
      setFailed(true)
      setBusy(false)
      making.current = false
    }
  }

  return (
    <div className="bleed-x mp-rise mb-3">
      <input
        type="text"
        autoFocus
        maxLength={80}
        aria-label="What the list is called"
        placeholder="What is it called?"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && void make()}
        className={fieldClass}
        style={{ minHeight: 60, paddingInline: 20 }}
      />
      {failed && <Problem className="mt-0.5">Could not make that list.</Problem>}
      {name.trim().length > 0 && (
        <CtaButton tone="quiet" disabled={busy} onClick={() => void make()} className="mt-0.5">
          {busy ? 'Making it…' : 'Make the list'}
        </CtaButton>
      )}
    </div>
  )
}
