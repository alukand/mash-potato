import { fetchLatestSession, fetchLockStatus, fetchMembers, fetchSessionRsvps } from './api'
import type { GroupInfo, TitlePart } from './api'
import { liveRound } from './pulse'
import type { LiveRound } from './pulse'
import { samePart } from './titleParts'

/**
 * The blind rounds open on this title right now, in the viewer's own groups,
 * the one that needs them first. It reads what Home reads about a round: who
 * is in and whose card is locked, never a score. A group that cannot be read
 * is left out; the invite sheet looks again before anything starts.
 */
export async function fetchTitleRounds(
  groups: GroupInfo[],
  userId: string,
  tmdbId: number,
  mediaType: 'movie' | 'tv',
  part: TitlePart | null,
): Promise<LiveRound[]> {
  const rounds = await Promise.all(
    groups.map(async (group) => {
      try {
        const live = await fetchLatestSession(group.id)
        if (
          live?.state !== 'blind' ||
          live.titleTmdbId !== tmdbId ||
          live.mediaType !== mediaType ||
          !samePart(live.titlePart, part)
        ) {
          return null
        }
        const [members, lockStatus, rsvps] = await Promise.all([
          fetchMembers(group.id),
          fetchLockStatus(live.id),
          fetchSessionRsvps(live.id).catch(() => []),
        ])
        return liveRound({ group, live, members, lockStatus, rsvps, night: null }, userId)
      } catch {
        return null
      }
    }),
  )
  return rounds.filter((r) => r !== null).sort((a, b) => a.rank - b.rank)
}
