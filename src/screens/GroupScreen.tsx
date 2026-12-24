import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchGroupCred, fetchGroupLog, fetchGroupTrophies, fetchRecommendations } from '../lib/api'
import type { GroupInfo, GroupLogEntry, MemberInfo, SessionInfo, TmdbResult } from '../lib/api'
import type { TrophyCount } from '../lib/trophies'
import type { OpenTitle } from '../lib/urlState'
import { GroupLog } from '../components/GroupLog'
import { GroupNext } from '../components/GroupNext'
import { GroupPeople } from '../components/GroupPeople'
import { GroupRound } from '../components/GroupRound'
import { GroupSettings } from '../components/GroupSettings'
import type { SettingKey } from '../components/GroupSettings'
import { GroupTop } from '../components/GroupTop'
import { PosterShelf } from '../components/PosterShelf'
import { TrophyShelf } from '../components/TrophyShelf'
import { Action, Problem, SectionTitle } from '../components/ui'
import { pickOf, useGroupPoll } from '../hooks/useGroupPoll'
import { useGroupRubric } from '../hooks/useGroupRubric'

interface GroupScreenProps {
  group: GroupInfo
  groups: GroupInfo[]
  members: MemberInfo[]
  userId: string
  /** Refetch the group's members (called after adding/removing someone). */
  onMembersChanged: () => void
  /** Refetch the group list itself (rename / leave / delete). */
  onGroupsChanged: () => Promise<void>
  onOpenTitle: OpenTitle
  /** Open a member's public profile. */
  onOpenUser: (userId: string) => void
  onSwitchGroup: (groupId: string) => void
  onCreateGroup: () => void
  /** Open a playlist (the group's shared lists live here). */
  onOpenPlaylist: (playlistId: string) => void
  /** Open the group's whole run (taste twins + recap) on the view-stack. */
  onOpenHistory: (groupId: string) => void
  /** Open one night: the blind card, or the Reveal. */
  onOpenNight: (groupId: string, sessionId: string) => void
  /** Arrive with the "next round" picker open (tapped on a night). */
  startOnMount?: boolean
  onStartShown?: () => void
  /**
   * Bumped by the app when it comes back to the foreground or a push is
   * tapped. Realtime does not replay what it missed, so the round, the vote,
   * the join queue and the log load again.
   */
  refreshTick?: number
  /** Start with Add friends open: the first thing a brand-new group needs. */
  addFriendsOnMount?: boolean
}

/**
 * One group: what are we up to? The round, then what comes after it, then
 * everything you have watched together. How the group is run is in Settings.
 * The app mounts a fresh one for each group, so nothing here carries over.
 */
export function GroupScreen({
  group,
  groups,
  members,
  userId,
  onMembersChanged,
  onGroupsChanged,
  onOpenTitle,
  onOpenUser,
  onSwitchGroup,
  onCreateGroup,
  onOpenPlaylist,
  onOpenHistory,
  onOpenNight,
  startOnMount = false,
  onStartShown,
  refreshTick,
  addFriendsOnMount = false,
}: GroupScreenProps) {
  /** Null while Settings is closed; `at` is the line it opened on. */
  const [settings, setSettings] = useState<{ at: SettingKey | null } | null>(null)
  const rubric = useGroupRubric(group.id, userId, members.length, group.tasteMode)
  const vote = useGroupPoll(group.id, userId, refreshTick)
  const [building, setBuilding] = useState(false)
  // A vote is on, perhaps opened on another device: the lining up here is over.
  if (building && vote.poll?.status === 'open') setBuilding(false)
  /** The round that is on; undefined until the round has answered. */
  const [live, setLive] = useState<SessionInfo | null | undefined>(undefined)

  const [log, setLog] = useState<GroupLogEntry[] | null>(null)
  const [logFailed, setLogFailed] = useState(false)
  // Wins the group voted for (round games, 20261003120000).
  const [trophies, setTrophies] = useState<TrophyCount[]>([])
  const [recs, setRecs] = useState<{ seed: string; mediaType: 'movie' | 'tv'; items: TmdbResult[] } | null>(null)
  const [cred, setCred] = useState<Map<string, number>>(new Map())

  // Mash Cred: reactions received on this group's threads (flair only).
  useEffect(() => {
    let cancelled = false
    fetchGroupCred(group.id)
      .then((m) => !cancelled && setCred(m))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [group.id])

  // The log, its story door, the trophies and the recommendations hang off
  // one fetch. It runs on mount, when the round changes, and when the app says
  // to look again, so a night that reveals while you sit on this tab lands in
  // the log without leaving and coming back. Only the latest request lands.
  const logSeq = useRef(0)
  const refreshLog = useCallback(() => {
    const seq = ++logSeq.current
    const current = () => seq === logSeq.current
    setLogFailed(false)
    fetchGroupTrophies(group.id)
      .then((t) => current() && setTrophies(t))
      .catch(() => {})
    fetchGroupLog(group.id)
      .then((entries) => {
        if (!current()) return
        setLog(entries)
        // Recommendations seed from the group's best-rated title.
        const seed = [...entries]
          .filter((e) => e.tmdbId !== null && e.mashed !== null)
          .sort((a, b) => (b.mashed ?? 0) - (a.mashed ?? 0))[0]
        if (!seed || seed.tmdbId === null) return
        const seedTmdbId = seed.tmdbId
        const ratedIds = new Set(entries.filter((e) => e.mediaType === seed.mediaType).map((e) => e.tmdbId))
        fetchRecommendations(seedTmdbId, seed.mediaType)
          .then(
            (items) =>
              current() &&
              setRecs({
                seed: seed.titleName,
                mediaType: seed.mediaType,
                items: items.filter((it) => !ratedIds.has(it.tmdbId)).slice(0, 12),
              }),
          )
          .catch(() => {})
      })
      .catch(() => current() && setLogFailed(true))
  }, [group.id])
  useEffect(() => {
    refreshLog()
    return () => {
      logSeq.current += 1
    }
  }, [refreshLog])

  // The app came back to the foreground or a push was tapped. Not on mount:
  // the effect above has only just loaded all of this.
  const seenTick = useRef(refreshTick)
  useEffect(() => {
    if (seenTick.current === refreshTick) return
    seenTick.current = refreshTick
    refreshLog()
  }, [refreshTick, refreshLog])

  // The pick is news until a round on it begins. Before the round and the log
  // have answered nobody knows, so it waits rather than offer to start a film
  // that is already on.
  const picked = pickOf(vote.poll)
  const closedAt = vote.poll?.closedAt ?? ''
  const pickDone =
    picked !== null &&
    (live === undefined ||
      (log === null && !logFailed) ||
      live?.titleId === picked.titleId ||
      (log ?? []).some(
        (e) => e.tmdbId === picked.tmdbId && e.mediaType === picked.mediaType && (e.revealedAt ?? '') > closedAt,
      ))
  const pick = pickDone ? null : picked
  // One light band on the page. A round that is on has it; then, for the owner,
  // a pick waiting to be started or a vote being lined up; then starting a round.
  const free = !live
  const nextHasIt = group.role === 'owner' && free && (pick !== null || building)

  function openSettings(at: SettingKey | null) {
    setSettings({ at })
    window.scrollTo(0, 0)
  }

  return (
    <div>
      <GroupTop
        group={group}
        groups={groups}
        settingsOpen={settings !== null}
        onToggleSettings={() => {
          if (settings === null) return openSettings(null)
          setSettings(null)
          window.scrollTo(0, 0)
        }}
        onSwitchGroup={onSwitchGroup}
        onCreateGroup={onCreateGroup}
      />

      {settings !== null && (
        <GroupSettings
          group={group}
          members={members}
          userId={userId}
          cred={cred}
          rubric={rubric}
          startAt={settings.at}
          onMembersChanged={onMembersChanged}
          onGroupsChanged={onGroupsChanged}
          onOpenUser={onOpenUser}
        />
      )}

      {/* While Settings is open the page steps aside. Collapsed, not unmounted:
          a picker keeps its search and a vote its choices. Not display: none,
          because coming back from none replays every entrance. And relative,
          because words that are only for screen readers are positioned: they
          would escape the clip and leave the page as tall as it was. */}
      <div className={settings !== null ? 'relative invisible h-0 overflow-hidden' : undefined}>
        <div className="flex flex-col gap-10 pt-3">
          <div className="flex flex-col gap-5">
            <GroupPeople
              group={group}
              members={members}
              userId={userId}
              addOnMount={addFriendsOnMount}
              refreshTick={refreshTick}
              onMembersChanged={onMembersChanged}
              onOpenMembers={() => openSettings('members')}
            />
            {rubric.dirty && (
              <Action onClick={() => openSettings('you')} className="-my-2">
                You changed how you score. Save it?
              </Action>
            )}
            <GroupRound
              group={group}
              userId={userId}
              onOpenNight={onOpenNight}
              onRoundChanged={refreshLog}
              onLive={setLive}
              quiet={nextHasIt}
              startOnMount={startOnMount}
              onStartShown={onStartShown}
              refreshTick={refreshTick}
            />
          </div>

          <GroupNext
            group={group}
            members={members}
            userId={userId}
            vote={vote}
            pick={pick}
            pickDone={pickDone}
            lit={free}
            building={building}
            onBuild={setBuilding}
            onOpenPlaylist={onOpenPlaylist}
            onOpenNight={onOpenNight}
          />

          {log === null && logFailed && (
            <section>
              <SectionTitle>The log</SectionTitle>
              <Problem className="bleed-x" onRetry={refreshLog}>
                Could not load your nights.
              </Problem>
            </section>
          )}
          {log !== null && log.length > 0 && (
            <GroupLog
              entries={log}
              onOpenHistory={() => onOpenHistory(group.id)}
              onOpenSession={(sessionId) => onOpenNight(group.id, sessionId)}
            />
          )}

          <TrophyShelf counts={trophies} members={members} userId={userId} />

          {recs && recs.items.length > 0 && (
            <PosterShelf
              heading={`Because you loved ${recs.seed}`}
              items={recs.items}
              onPick={(it) => onOpenTitle(it.tmdbId, recs.mediaType)}
            />
          )}
        </div>
      </div>
    </div>
  )
}
