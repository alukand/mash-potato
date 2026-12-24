import {
  fetchAllScorecards,
  fetchLastReveal,
  fetchLatestSession,
  fetchLockStatus,
  fetchMembers,
  fetchSessionRsvps,
} from './api'
import type { GroupInfo, MemberInfo, SessionInfo } from './api'
import { weightsFromRubric } from './mapping'
import { participation } from './rsvp'
import type { Participation } from './rsvp'
import { revealHeadline } from './revealHeadline'
import { analyze } from './scoring'

/** A night that is over, and what it came down to for this member. */
export interface Night {
  session: SessionInfo
  /** Null while it is sealed for you: RLS hides the cards until yours is locked. */
  mashed: number | null
  /** "United on Acting. Split over Pacing.", under the same rule as `mashed`. */
  headline: string | null
}

/** One group's latest activity: what Home and the group's page both show. */
export interface GroupPulse {
  group: GroupInfo
  /** The round being scored blind right now, and where everyone stands in it. */
  live: SessionInfo | null
  members: MemberInfo[]
  rsvps: { memberId: string; status: 'in' | 'pass' }[]
  lockStatus: { memberId: string; locked: boolean }[]
  /** The last night revealed, whether or not a new round has started since. */
  night: Night | null
}

async function readNight(session: SessionInfo): Promise<Night> {
  const cards = await fetchAllScorecards(session.id)
  const rubric = session.rubric ?? []
  const { mashed, mostUnited, mostContested } = analyze(
    rubric.map((e) => e.key),
    cards,
    weightsFromRubric(rubric),
  )
  const labelFor = (key: string) => rubric.find((e) => e.key === key)?.label ?? key
  return {
    session,
    mashed,
    headline: mashed !== null && mostUnited && mostContested ? revealHeadline(mostUnited, mostContested, labelFor) : null,
  }
}

export async function loadPulse(group: GroupInfo): Promise<GroupPulse> {
  const latest = await fetchLatestSession(group.id)
  if (latest?.state !== 'blind') {
    return { group, live: null, members: [], rsvps: [], lockStatus: [], night: latest && (await readNight(latest)) }
  }
  const [members, lockStatus, rsvps, night] = await Promise.all([
    fetchMembers(group.id),
    fetchLockStatus(latest.id),
    fetchSessionRsvps(latest.id).catch(() => []),
    // the round is what matters here: a last night that will not load is just not shown
    fetchLastReveal(group.id)
      .then((s) => s && readNight(s))
      .catch(() => null),
  ])
  return { group, live: latest, members, rsvps, lockStatus, night }
}

export interface LiveRound {
  group: GroupInfo
  session: SessionInfo
  part: Participation
  mine: 'in' | 'invited' | 'passed'
  iLocked: boolean
  /** Every card the round is open to has locked: the Reveal is one tap away. */
  allIn: boolean
  /** Who has locked, and who is still expected to: you first in each. */
  lockedIds: string[]
  outIds: string[]
  members: MemberInfo[]
  inviter: string
  /** 0 needs my score, 1 ready to reveal, 2 sealed and waiting, 3 passed */
  rank: 0 | 1 | 2 | 3
}

/** The live round in a pulse, from where this member stands; null when there is none. */
export function liveRound(pulse: GroupPulse, userId: string): LiveRound | null {
  const { group, live: session, members, rsvps, lockStatus } = pulse
  if (!session) return null
  const part = participation({
    memberIds: members.map((m) => m.userId),
    rsvps,
    scoredMemberIds: lockStatus.map((l) => l.memberId),
    sessionCreatedAt: session.createdAt,
  })
  const mine = part.status.get(userId) ?? 'invited'
  const lockedIds = new Set(lockStatus.filter((l) => l.locked).map((l) => l.memberId))
  const iLocked = lockedIds.has(userId)
  // reveal_session mirrors this
  const allIn = [...part.inIds, ...part.invitedIds].every((id) => lockedIds.has(id))
  const youFirst = (a: string, b: string) => Number(b === userId) - Number(a === userId)
  const expected = [...part.inIds, ...part.invitedIds].sort(youFirst)
  const inviter =
    session.createdBy === userId
      ? 'You'
      : (members.find((m) => m.userId === session.createdBy)?.displayName ?? 'Someone')
  const rank = iLocked ? (allIn ? 1 : 2) : mine === 'passed' ? 3 : 0
  return {
    group,
    session,
    part,
    mine,
    iLocked,
    allIn,
    lockedIds: expected.filter((id) => lockedIds.has(id)),
    outIds: expected.filter((id) => !lockedIds.has(id)),
    members,
    inviter,
    rank,
  }
}

/** The film the app rests in: the round that needs you, else the last night. */
export function houseFilmOf(pulses: GroupPulse[], userId: string): string | null {
  const rounds = pulses.flatMap((p) => liveRound(p, userId) ?? []).sort((a, b) => a.rank - b.rank)
  if (rounds.length > 0) return rounds[0].session.posterPath
  return lastNights(pulses)[0]?.session.posterPath ?? null
}

/** When a night was: the Reveal, not the evening the round was opened. */
export const nightAt = (session: SessionInfo) => session.revealedAt ?? session.createdAt

/** Every group's last night, newest first. */
export function lastNights(pulses: GroupPulse[]): (Night & { group: GroupInfo })[] {
  return pulses
    .flatMap((p) => (p.night ? [{ ...p.night, group: p.group }] : []))
    .sort((a, b) => nightAt(b.session).localeCompare(nightAt(a.session)))
}
