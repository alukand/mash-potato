import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchGroupPoll, onPollChange } from '../lib/api'
import type { GroupPollInfo, PollOptionInfo } from '../lib/api'

/** A closed vote stays on the group page this long, then reads as no vote. */
const CLOSED_VOTE_DAYS = 7

function closedLongAgo(closedAt: string | null): boolean {
  if (!closedAt) return false
  return Date.now() - new Date(closedAt).getTime() > CLOSED_VOTE_DAYS * 86_400_000
}

/** The group's vote: undefined while it loads, null when there is none to show. */
export function useGroupPoll(groupId: string, userId: string, refreshTick?: number) {
  const [latest, setLatest] = useState<GroupPollInfo | null | undefined>(undefined)
  /** The last load got no answer, so "no vote" is only a guess. */
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    try {
      setLatest(await fetchGroupPoll(groupId, userId))
      setFailed(false)
    } catch {
      // A failed reload is not "no vote": keep this group's poll on screen.
      // With nothing to keep it settles on null, beside a way to try again.
      setLatest((prev) => (prev && prev.groupId === groupId ? prev : null))
      setFailed(true)
    }
  }, [groupId, userId])

  useEffect(() => {
    void load()
    const unsubscribe = onPollChange(groupId, () => void load())
    return unsubscribe
  }, [load, groupId])

  // Back from the background, or a push was tapped: realtime does not replay
  // what it missed. Not on mount, where the effect above already loads. The
  // poll on screen stays put until the answer lands.
  const seenTick = useRef(refreshTick)
  useEffect(() => {
    if (seenTick.current === refreshTick) return
    seenTick.current = refreshTick
    void load()
  }, [refreshTick, load])

  // The fetch returns the latest vote whatever its age, and a pick from last
  // month is not news: a week after it closed it reads as no vote at all.
  const poll = latest?.status === 'closed' && closedLongAgo(latest.closedAt) ? null : latest
  return { poll, failed, load }
}

export type GroupVote = ReturnType<typeof useGroupPoll>

export const votesIn = (poll: GroupPollInfo): number => poll.options.reduce((n, o) => n + o.voterIds.length, 0)

/**
 * What a closed vote settled on. Closing always crowns an option (a tie goes
 * to the first one listed), so a vote nobody cast or a dead heat would read as
 * a real pick. It is not one.
 */
export function pickOf(poll: GroupPollInfo | null | undefined): PollOptionInfo | null {
  if (poll?.status !== 'closed') return null
  const tallies = poll.options.map((o) => o.voterIds.length).sort((a, b) => b - a)
  if (!tallies[0] || tallies[0] === tallies[1]) return null
  return poll.options.find((o) => o.id === poll.winnerOptionId) ?? null
}
