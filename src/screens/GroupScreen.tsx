import { useCallback, useEffect, useRef, useState } from 'react'
import {
  deleteGroup,
  createPlaylist,
  fetchGroupCred,
  fetchGroupLog,
  fetchGroupPlaylists,
  fetchGroupRubrics,
  fetchGroupTrophies,
  fetchMyRubricPresets,
  fetchRecommendations,
  removeMember,
  renameGroup,
  saveMyRubric,
  savePersonalRubric,
  setGroupTasteMode,
} from '../lib/api'
import type {
  GroupInfo,
  GroupLogEntry,
  GroupRubricRow,
  MemberInfo,
  PlaylistSummary,
  TmdbResult,
  UserRubricPreset,
} from '../lib/api'
import {
  TASTE_MODES,
  defaultRubricRows,
  mashRubrics,
} from '../lib/rubricCatalog'
import { credFlair } from '../lib/cred'
import { Avatar } from '../components/avatars'
import type { MemberRubric, TasteMode } from '../lib/rubricCatalog'
import { AVATAR_PALETTE } from '../lib/palette'
import {
  CtaButton,
  GearIcon,
  GroupMark,
  HeaderAction,
  SettingsButton,
  TasteModePicker,
  fieldClassSm,
} from '../components/ui'
import { CategoryLegend } from '../components/CategoryLegend'
import { GroupLog } from '../components/GroupLog'
import { GroupPoll } from '../components/GroupPoll'
import { PlaylistCard } from '../components/PlaylistCard'
import { PosterShelf } from '../components/PosterShelf'
import { SessionPanel } from '../components/SessionPanel'
import { StartRound } from '../components/StartRound'
import { AddGroupMembers } from '../components/AddGroupMembers'
import { RubricRowsEditor } from '../components/RubricRowsEditor'
import { GroupDiscoverySettings } from '../components/GroupDiscoverySettings'
import { JoinRequests } from '../components/JoinRequests'
import { GroupGamesSettings } from '../components/GroupGamesSettings'
import { GroupGenreRule } from '../components/GroupGenreRule'
import { TrophyShelf } from '../components/TrophyShelf'
import type { TrophyCount } from '../lib/trophies'
import type { OpenTitle } from '../lib/urlState'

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
  /** Open a playlist (the group's shared watchlists live here). */
  onOpenPlaylist: (playlistId: string) => void
  /** A round was started in a DIFFERENT group; the caller switches to it. */
  onStartedInGroup: (groupId: string) => void
  /** Open the group's whole run (taste twins + recap) on the view-stack. */
  onOpenHistory: (groupId: string) => void
  /**
   * A night to reopen, handed down from a pushed view that has no reach into
   * this screen's state (the history screen). Cleared via `onSessionOpened`
   * so it fires once rather than re-opening on every render.
   */
  openSessionId?: string | null
  onSessionOpened?: () => void
  /**
   * Bumped by the app when it comes back to the foreground or a push is
   * tapped. Realtime does not replay what it missed, so the round, the vote,
   * the join queue and the log load again.
   */
  refreshTick?: number
  /** Start with Add friends open: the first thing a brand-new group needs. */
  addFriendsOnMount?: boolean
}

// Live group view. Members + rubrics come from Postgres through RLS.
//
// Section order tells the story: the round (SessionPanel), the memory (log),
// the identity (rubric), and only then the admin (members + manage). Account
// actions live on the Profile, not here.
//
// How a group scores is the GROUP's mode (group.tasteMode), not each member's
// personal one. Cinephile groups keep per-member rubrics: everyone edits their
// own and the group's effective rubric is the mash — each category's weight is
// the mean across members, counting 0 for anyone who doesn't carry it (see
// rubricCatalog.mashRubrics). Normie groups are a no-configuration surface:
// everyone carries the same three rows, so there is nothing to edit and the
// editor is hidden entirely.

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
  onStartedInGroup,
  onOpenHistory,
  openSessionId = null,
  onSessionOpened,
  refreshTick,
  addFriendsOnMount = false,
}: GroupScreenProps) {
  const isOwner = group.role === 'owner'
  // Normie groups: one shared three-part rubric, no per-member editing.
  const isCasual = group.tasteMode === 'casual'

  // ---- switching how the group scores (owner-only; resets rubrics) ----
  const [modeDraft, setModeDraft] = useState<TasteMode | null>(null)
  const [modeBusy, setModeBusy] = useState(false)
  const [modeError, setModeError] = useState<string | null>(null)

  // The gear gates the group's settings cluster (rubric, members, manage);
  // the default view stays about the round: score, log, watchlists.
  const [settingsOpen, setSettingsOpen] = useState(false)
  // "Start the next round" on a revealed panel opens the picker below it.
  const [startOpen, setStartOpen] = useState(false)
  // A log row reopens that night in the panel (null = the latest round).
  const [viewSessionId, setViewSessionId] = useState<string | null>(null)
  // Bumped when a round starts here, so the panel remounts onto the new round
  // instead of waiting on a realtime echo that may not come.
  const [roundNonce, setRoundNonce] = useState(0)

  const [others, setOthers] = useState<MemberRubric[]>([])
  const [saved, setSaved] = useState<GroupRubricRow[] | null>(null)
  const [rows, setRows] = useState<GroupRubricRow[] | null>(null)
  // A failed rubric load, shown where the rubric would be (rows stays null).
  const [rubricError, setRubricError] = useState<string | null>(null)
  const [log, setLog] = useState<GroupLogEntry[]>([])
  const [cred, setCred] = useState<Map<string, number>>(new Map())
  // The trophy shelf: wins the group voted for (round games, 20261003120000).
  const [trophies, setTrophies] = useState<TrophyCount[]>([])
  // ---- shared watchlists ----
  const [watchlists, setWatchlists] = useState<PlaylistSummary[] | null>(null)
  const [newListName, setNewListName] = useState('')
  // The name field waits behind "+ New watchlist": a brand-new group already
  // has enough empty inputs asking what comes next.
  const [newListOpen, setNewListOpen] = useState(false)
  const [listBusy, setListBusy] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [recs, setRecs] = useState<{
    seed: string
    mediaType: 'movie' | 'tv'
    items: TmdbResult[]
  } | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  // Two-step guards for the edits that used to fire instantly.
  const [confirmReset, setConfirmReset] = useState(false)
  /** Preset id awaiting "yes, replace my unsaved sliders". */
  const [confirmApplyPreset, setConfirmApplyPreset] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [justSaved, setJustSaved] = useState(false)

  // ---- personal presets ----
  const [presets, setPresets] = useState<UserRubricPreset[]>([])
  const [presetName, setPresetName] = useState('')
  const [showSavePreset, setShowSavePreset] = useState(false)
  const [presetBusy, setPresetBusy] = useState(false)

  // ---- add members (owner) ----
  const [showAdd, setShowAdd] = useState(addFriendsOnMount)
  // ---- manage group (rename / remove / leave / delete) ----
  const [manageOpen, setManageOpen] = useState(false)
  const manageRef = useRef<HTMLElement | null>(null)
  // "Start the next round" sits at the foot of a long reveal, and the picker
  // opens just below it: bring it up and put the cursor in the search, or the
  // tap looks like it did nothing.
  const startRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!startOpen) return
    const el = startRef.current
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    el.querySelector<HTMLInputElement>('input[type="text"], input[type="search"]')?.focus({
      preventScroll: true,
    })
  }, [startOpen])
  const [newName, setNewName] = useState(group.name)
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null)
  const [confirmEnd, setConfirmEnd] = useState(false) // leave (member) / delete (owner)
  const [manageBusy, setManageBusy] = useState(false)
  const [manageError, setManageError] = useState<string | null>(null)
  const [renamed, setRenamed] = useState(false)


  // Every member's rubric for this group. Only the latest request lands. A
  // refetch (members came or went) refreshes the others and leaves my sliders
  // alone, since they may be mid-edit. `replaceMine` is for a first load, a
  // retry, and a mode switch that rewrote every row on the server.
  const rubricSeq = useRef(0)
  const loadRubrics = useCallback(
    async (replaceMine = true) => {
      const seq = ++rubricSeq.current
      setRubricError(null)
      try {
        const all = await fetchGroupRubrics(group.id)
        if (seq !== rubricSeq.current) return
        const mine = all.find((m) => m.userId === userId)?.rows ?? defaultRubricRows()
        setSaved((prev) => (replaceMine || prev === null ? mine : prev))
        setRows((prev) => (replaceMine || prev === null ? mine : prev))
        setOthers(all.filter((m) => m.userId !== userId))
      } catch {
        if (seq === rubricSeq.current) setRubricError('Could not load the group rubric.')
      }
    },
    [group.id, userId],
  )

  useEffect(() => {
    let cancelled = false
    void loadRubrics()
    fetchMyRubricPresets(userId)
      .then((p) => !cancelled && setPresets(p))
      .catch(() => {})
    // Mash Cred: reactions received on this group's threads (flair only).
    setCred(new Map())
    fetchGroupCred(group.id)
      .then((m) => !cancelled && setCred(m))
      .catch(() => {})
    setTrophies([])
    // Shared watchlists: any member curates them.
    setWatchlists(null)
    fetchGroupPlaylists(group.id)
      .then((w) => !cancelled && setWatchlists(w))
      .catch(() => !cancelled && setWatchlists([]))
    return () => {
      cancelled = true
      // anything still in flight belongs to the group we just left
      rubricSeq.current += 1
    }
  }, [group.id, userId, loadRubrics])

  // The log, its story door, the trophy shelf and the recommendations hang off
  // one fetch. It runs on mount, when the round on the panel changes, and when
  // the app says to look again, so a night that reveals while you sit on this
  // tab lands in the log without leaving and coming back. Only the latest
  // request lands.
  const logSeq = useRef(0)
  const refreshLog = useCallback(() => {
    const seq = ++logSeq.current
    const current = () => seq === logSeq.current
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
        const ratedIds = new Set(
          entries.filter((e) => e.mediaType === seed.mediaType).map((e) => e.tmdbId),
        )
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
      .catch(() => {})
  }, [group.id])
  useEffect(() => {
    setRecs(null)
    refreshLog()
    return () => {
      logSeq.current += 1
    }
  }, [refreshLog])

  // A fight or a best-take vote just closed on the panel: recount the shelf.
  const refreshTrophies = useCallback(() => {
    fetchGroupTrophies(group.id)
      .then(setTrophies)
      .catch(() => {})
  }, [group.id])

  // The app came back to the foreground or a push was tapped. Not on mount:
  // the effect above has only just loaded all of this.
  const seenTick = useRef(refreshTick)
  useEffect(() => {
    if (seenTick.current === refreshTick) return
    seenTick.current = refreshTick
    refreshLog()
  }, [refreshTick, refreshLog])

  // Members came or went, and the mash divides by everyone, so the sentence
  // under the Mashed card and the preview are stale until the rubrics load
  // again. An empty list is the member fetch still in flight, not a change.
  const memberCount = members.length
  const seenMemberCount = useRef(memberCount)
  useEffect(() => {
    if (memberCount === 0 || seenMemberCount.current === memberCount) return
    const firstLoad = seenMemberCount.current === 0
    seenMemberCount.current = memberCount
    if (!firstLoad) void loadRubrics(false)
  }, [memberCount, loadRubrics])

  // Manage panel state belongs to one group at a time.
  useEffect(() => {
    setManageOpen(false)
    setConfirmRemoveId(null)
    setConfirmEnd(false)
    setManageError(null)
    setRenamed(false)
    setViewSessionId(null)
  }, [group.id])

  // The name field follows the group's name on its own. Tied to the reset
  // above, a successful rename snapped the panel shut before "Saved" showed.
  useEffect(() => setNewName(group.name), [group.name])

  // A night handed back from the history screen. Consumed immediately, so
  // clearing the banner ("Back to the current round") doesn't snap straight back.
  useEffect(() => {
    if (!openSessionId) return
    setViewSessionId(openSessionId)
    onSessionOpened?.()
  }, [openSessionId, onSessionOpened])

  async function handleSavePreset() {
    if (presetBusy || busy || rows === null || presetName.trim().length === 0 || !rows.some((row) => row.enabled && row.weight > 0)) return
    setPresetBusy(true)
    setError(null)
    try {
      await savePersonalRubric(userId, null, presetName.trim(), rows)
      setPresets(await fetchMyRubricPresets(userId))
      setPresetName('')
      setShowSavePreset(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the preset')
    } finally {
      setPresetBusy(false)
    }
  }

  async function handleRename() {
    const name = newName.trim()
    if (name.length === 0 || name === group.name) return
    setManageBusy(true)
    setManageError(null)
    try {
      await renameGroup(group.id, name)
      // the rename stood, whatever the refresh does (see handleEndMembership)
      await onGroupsChanged().catch(() => {})
      setRenamed(true)
      setTimeout(() => setRenamed(false), 2000)
    } catch (err) {
      setManageError(err instanceof Error ? err.message : 'Could not rename the group')
    } finally {
      setManageBusy(false)
    }
  }

  async function handleRemoveMember(memberId: string) {
    setManageBusy(true)
    setManageError(null)
    try {
      await removeMember(group.id, memberId)
      setConfirmRemoveId(null)
      onMembersChanged()
    } catch (err) {
      setManageError(err instanceof Error ? err.message : 'Could not remove that member')
    } finally {
      setManageBusy(false)
    }
  }

  /** Member: leave the group. Owner: delete it for everyone. */
  async function handleEndMembership() {
    setManageBusy(true)
    setManageError(null)
    try {
      if (isOwner) await deleteGroup(group.id)
      else await removeMember(group.id, userId)
    } catch (err) {
      setManageError(
        err instanceof Error
          ? err.message
          : isOwner
            ? 'Could not delete the group'
            : 'Could not leave the group',
      )
      setManageBusy(false)
      return
    }
    // The write stood. A refresh that fails after it is not a failed delete
    // (it used to be reported as one, for a group that was already gone).
    try {
      await onGroupsChanged()
      // this screen unmounts (or switches group) via the refreshed list
    } catch {
      // The list is stale, not the write. Free the buttons: the same tap
      // again deletes nothing and retries the refresh.
      setConfirmEnd(false)
      setManageBusy(false)
    }
  }

  async function handleCreateWatchlist() {
    // Enter in the name field lands here too; the busy check is the guard
    // the disabled button can't provide.
    if (listBusy) return
    const name = newListName.trim()
    if (name.length === 0) return
    setListBusy(true)
    setListError(null)
    try {
      await createPlaylist(userId, name, group.id)
    } catch {
      // Was swallowed: the button re-enabled and nothing said why.
      setListError('Could not create that watchlist.')
      setListBusy(false)
      return
    }
    setNewListName('')
    setNewListOpen(false)
    try {
      setWatchlists(await fetchGroupPlaylists(group.id))
    } catch {
      // it was created; the list catches up on the next load
    } finally {
      setListBusy(false)
    }
  }

  // A round started here. The panel may be on an earlier night, and the
  // realtime echo that would flip it is not guaranteed, so go to the latest
  // and remount the panel (its key carries the nonce) onto the new round.
  function handleRoundStarted() {
    setStartOpen(false)
    setViewSessionId(null)
    setRoundNonce((n) => n + 1)
    window.scrollTo(0, 0)
  }

  // The header's Settings pill: swap between the round and the settings
  // cluster (rubric, members, manage), landing at the top of the page either
  // way. Scrolling the cluster itself into view pushed the header off screen,
  // and with it the Done that closes this.
  function toggleSettings() {
    setSettingsOpen((open) => {
      const next = !open
      if (next) {
        setConfirmRemoveId(null)
        setConfirmEnd(false)
        setManageError(null)
        setNewName(group.name)
      }
      return next
    })
    window.scrollTo(0, 0)
  }

  const dirty = rows !== null && saved !== null && JSON.stringify(rows) !== JSON.stringify(saved)
  const enabledRows = (rows ?? []).filter((r) => r.enabled)
  const total = enabledRows.reduce((sum, r) => sum + r.weight, 0)
  // Live preview: the group's mashed rubric with YOUR current (unsaved) edits.
  const effective =
    rows === null ? [] : mashRubrics([...others, { userId, rows }])
  const effectiveMax = Math.max(1, ...effective.map((r) => r.weight))
  // Your own weight per category, for the "you 30 → group 18" readout.
  const myWeights =
    rows === null
      ? null
      : new Map(rows.filter((r) => r.enabled).map((r) => [r.key, r.weight]))

  // A night reopened from the log, named by the same date its log row shows.
  const viewedAt = viewSessionId
    ? (log.find((e) => e.sessionId === viewSessionId)?.revealedAt ?? null)
    : null
  const viewedDate = viewedAt
    ? new Date(viewedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : null

  // Confirmed switch: the DB trigger re-seeds every member's rubric for this
  // group, so tuned weights go. Past rounds keep their own snapshots.
  async function handleSwitchMode() {
    if (modeDraft === null || modeDraft === group.tasteMode) return
    setModeBusy(true)
    setModeError(null)
    try {
      await setGroupTasteMode(group.id, modeDraft)
    } catch (err) {
      // The confirm panel is still open, and it is where this message renders.
      setModeError(err instanceof Error ? err.message : 'Could not switch modes')
      setModeBusy(false)
      return
    }
    // The switch stood. Everything after it is a refresh, and a refresh that
    // fails is not a failed switch (it was reported as one, inside the panel
    // that had just closed).
    setModeDraft(null)
    setModeBusy(false)
    // rubrics were rewritten server-side: drop the old rows, pull the new
    setSaved(null)
    setRows(null)
    try {
      await onGroupsChanged()
    } catch {
      // the switch stood
    }
    await loadRubrics()
  }

  async function handleSave() {
    if (busy || rows === null) return
    setBusy(true)
    setError(null)
    try {
      await saveMyRubric(group.id, userId, rows)
      setSaved(rows)
      setJustSaved(true)
      setTimeout(() => setJustSaved(false), 2000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    // A flex column purely so the settings cluster can sit visually right
    // under the switcher (order) while staying late in the DOM. The control
    // is in the header; opening it used to jump you ~1000px down the page.
    <div className="flex flex-col">
      {/* ---- your groups: pick which one you're looking at ---- */}
      <div className="mp-rise -mx-5 mb-5 flex order-[-2] items-center gap-2 px-5">
        <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {groups.map((g) => {
            const active = g.id === group.id
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => !active && onSwitchGroup(g.id)}
                className={`flex shrink-0 items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3.5 text-[12px] font-semibold transition-colors ${
                  active
                    ? 'border-teal/50 bg-teal/10 text-teal'
                    : 'border-line bg-surface-2 text-muted hover:text-text'
                }`}
              >
                <GroupMark groupId={g.id} name={g.name} size={22} />
                {/* capped: an 80-character name pushed the row off screen */}
                <span className="max-w-[55vw] truncate">{g.name}</span>
              </button>
            )
          })}
          <button
            type="button"
            onClick={onCreateGroup}
            aria-label="Create a group"
            className="flex shrink-0 items-center gap-1 rounded-full border border-dashed border-line px-3 py-2 text-[12px] font-semibold text-muted transition-colors hover:border-teal/50 hover:text-text"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
              <path d="M12 5v14M5 12h14" />
            </svg>
            New group
          </button>
        </div>
      </div>

      <section className="order-[-2] mb-5">
        <div className="flex flex-wrap gap-2">
          {isOwner && <button type="button" aria-expanded={showAdd} aria-controls="group-add-friends" onClick={() => setShowAdd((open) => !open)} className="min-h-11 rounded-full border border-teal/40 px-4 text-[13px] font-semibold text-teal">{showAdd ? 'Close add friends' : '+ Add friends'}</button>}
          <button type="button" onClick={() => {
            setSettingsOpen(true)
            if (!isCasual) setEditOpen(true)
            requestAnimationFrame(() => document.getElementById('group-rubric-editor')?.scrollIntoView({ block: 'start', behavior: 'auto' }))
          }} className="min-h-11 rounded-full border border-line px-4 text-[13px] font-semibold text-muted hover:text-text">{isCasual ? 'How this group scores' : 'Edit my rubric'}{dirty && <span className="ml-2 text-gold">Unsaved</span>}</button>
        </div>
        {showAdd && isOwner && <div id="group-add-friends" className="mp-card mt-3 rounded-[22px] p-4"><AddGroupMembers key={group.id} group={group} userId={userId} onAdded={onMembersChanged} /></div>}
      </section>

      {/* People asking to join (an approval group's owner only; empty = nothing) */}
      {isOwner && <JoinRequests key={group.id} groupId={group.id} userId={userId} onApproved={onMembersChanged} refreshTick={refreshTick} />}

      {/* The settings control lives in the app header's top-right slot, the
          same place on every screen. It used to be an unlabelled cog pinned
          to the end of the scrolling chip strip, where it read as one more
          group chip. */}
      <HeaderAction>
        <SettingsButton open={settingsOpen} onClick={toggleSettings} />
      </HeaderAction>

      {/* Group settings is a view of its own: while it is open the round, the
          log and the shelves step aside, so the cluster is not a 5000px
          preamble to the page you came for. Collapsed, not unmounted: a live
          round keeps its sliders and its poll. And not display: none, because
          coming back from none replays every entrance animation. */}
      <div className={settingsOpen ? 'invisible h-0 overflow-hidden' : 'contents'}>
      {/* ---- a night reopened from the log. It can be the latest one, so the
          copy names the night by its date and never calls it earlier ---- */}
      {viewSessionId && (
        <div className="mp-rise mb-4 flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface-2 py-0.5 pl-4 pr-3">
          <p className="min-w-0 text-[12px] leading-snug text-muted">
            {viewedDate ? `From the log, ${viewedDate}.` : 'Reopened from the log.'}
          </p>
          {/* the pill keeps its size; the button around it is the 44px target */}
          <button
            type="button"
            onClick={() => setViewSessionId(null)}
            className="group flex min-h-11 shrink-0 items-center"
          >
            <span className="rounded-full border border-teal/40 bg-teal/10 px-3 py-1.5 text-[12px] font-semibold text-teal transition-colors group-hover:bg-teal/20">
              Back to the current round
            </span>
          </button>
        </div>
      )}

      {/* ---- the group's round: score blind / the Reveal, in place ---- */}
      <div className="mb-7">
        <SessionPanel
          // One mount per night, and a fresh one after a round starts here.
          key={`${viewSessionId ?? 'latest'}:${roundNonce}`}
          group={group}
          members={members}
          userId={userId}
          viewSessionId={viewSessionId}
          refreshTick={refreshTick}
          onRoundChanged={refreshLog}
          onRosterStale={onMembersChanged}
          onOpenTitle={onOpenTitle}
          startRound={
            <StartRound
              group={group}
              groups={groups}
              userId={userId}
              onStarted={handleRoundStarted}
              onStartedInGroup={onStartedInGroup}
            />
          }
          onStartNext={() => setStartOpen(true)}
          onViewLatest={() => {
            setViewSessionId(null)
            window.scrollTo(0, 0)
          }}
          onDiscuss={(tmdbId, mediaType, seed, part) =>
            onOpenTitle(tmdbId, mediaType, { part, discuss: { groupId: group.id, seed } })
          }
          onGamesSettled={refreshTrophies}
        />
      </div>

      {/* ---- pick the next one (opened from a revealed panel) ---- */}
      {startOpen && (
        <div ref={startRef} className="mb-7 scroll-mt-4">
          <StartRound
            group={group}
            groups={groups}
            userId={userId}
            onStarted={handleRoundStarted}
            onStartedInGroup={onStartedInGroup}
          />
        </div>
      )}

      {/* ---- Group log: everything rated together (the group's memory) ---- */}
      {log.length > 0 && (
        <div className="mb-7">
          <GroupLog
            entries={log}
            onOpenHistory={() => onOpenHistory(group.id)}
            onOpenSession={(sessionId) => {
              setViewSessionId(sessionId)
              window.scrollTo(0, 0)
            }}
            animationDelay="60ms"
          />
        </div>
      )}

      {/* ---- the trophy shelf: what the group has voted to each member ---- */}
      <TrophyShelf counts={trophies} members={members} userId={userId} />

      {/* ---- what to mash next, seeded by the group's best round ---- */}
      {recs && recs.items.length > 0 && (
        <div className="mp-rise mb-7" style={{ animationDelay: '90ms' }}>
          <PosterShelf
            heading={`Because you loved ${recs.seed}`}
            items={recs.items}
            onPick={(it) => onOpenTitle(it.tmdbId, recs.mediaType)}
          />
        </div>
      )}

      {/* ---- what's next? the group votes on it ---- */}
      <GroupPoll key={group.id} group={group} members={members} userId={userId} refreshTick={refreshTick} />

      {/* ---- shared watchlists: what to watch next, curated together ---- */}
      <section className="mp-rise mb-7" style={{ animationDelay: '100ms' }}>
        <p className="mb-2.5 px-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
          Watchlists{' '}
          <span className="tabular ml-1 font-mono text-[10px]">
            {watchlists?.length || ''}
          </span>
        </p>
        <div className="mp-card overflow-hidden rounded-[22px]">
          {watchlists === null ? (
            <p className="px-5 py-4 text-[13px] text-muted">Loading…</p>
          ) : (
            <>
              {watchlists.length === 0 && (
                <p className="px-5 pb-1 pt-4 text-[13px] leading-snug text-muted">
                  A shared list everyone in {group.name} can add to. Queue up the next
                  movie nights.
                </p>
              )}
              <div className="divide-y divide-line/50">
                {watchlists.map((w) => (
                  <PlaylistCard
                    key={w.id}
                    name={w.name}
                    itemCount={w.itemCount}
                    posters={w.posters}
                    description={w.description}
                    onOpen={() => onOpenPlaylist(w.id)}
                  />
                ))}
              </div>
              <div className="border-t border-line/50 px-4">
                <button
                  type="button"
                  aria-expanded={newListOpen}
                  aria-controls="group-new-watchlist"
                  onClick={() => {
                    setNewListOpen((open) => !open)
                    setListError(null)
                  }}
                  className="flex min-h-11 w-full items-center text-left text-[13px] font-semibold text-teal"
                >
                  + New watchlist
                </button>
                {newListOpen && (
                  <div id="group-new-watchlist" className="pb-3">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        autoFocus
                        maxLength={80}
                        aria-label="Watchlist name"
                        placeholder="New watchlist…"
                        value={newListName}
                        onChange={(e) => setNewListName(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && void handleCreateWatchlist()}
                        className={`min-h-11 flex-1 ${fieldClassSm}`}
                      />
                      <button
                        type="button"
                        disabled={listBusy || newListName.trim().length === 0}
                        onClick={() => void handleCreateWatchlist()}
                        className="min-h-11 shrink-0 rounded-full border border-teal/40 bg-teal/10 px-4 text-[12px] font-semibold text-teal disabled:opacity-50"
                      >
                        {listBusy ? 'Creating…' : 'Create'}
                      </button>
                    </div>
                    {listError && (
                      <p role="alert" className="mt-2 text-[13px] leading-snug text-coral">
                        {listError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </section>
      </div>

      {/* ---- the settings cluster: rubric + members + manage (gear-gated) ---- */}
      {settingsOpen && (
      <div className="order-[-1] mb-7">
      {/* ---- How this group scores (the mode) ---- */}
      <section id={isCasual ? 'group-rubric-editor' : undefined} className="mp-rise scroll-mt-5" style={{ animationDelay: '100ms' }}>
        <div className="mb-3 flex items-baseline justify-between px-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            How this group scores
          </p>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-teal">
            {TASTE_MODES[group.tasteMode].plural}
          </p>
        </div>
        <div className="mp-card rounded-[26px] p-5">
          <p className="text-[13px] leading-snug text-muted">
            {TASTE_MODES[group.tasteMode].blurb}
            {isCasual && ' Everyone scores the same three categories, so there is nothing to set up.'}
          </p>
          {/* The door out of the simple mode. Casual groups hide the editor
              entirely, so without this there is no sign the depth exists. */}
          <p className="mt-2 text-[13px] leading-snug text-muted">
            {isCasual
              ? `${TASTE_MODES.buff.plural} score the craft rubric instead: seven categories, each with its own weight.`
              : `${TASTE_MODES.casual.plural} score three quick calls instead, with no weights to tune.`}{' '}
            {isOwner
              ? 'You can switch this group over any time.'
              : `Ask the group owner if you'd rather score as ${
                  isCasual ? TASTE_MODES.buff.plural : TASTE_MODES.casual.plural
                }.`}
          </p>
          {isOwner &&
            (modeDraft === null ? (
              <button
                type="button"
                onClick={() => setModeDraft(isCasual ? 'buff' : 'casual')}
                className="mt-3 w-full rounded-full border border-line py-2.5 text-[12px] font-semibold text-muted transition-colors hover:border-teal/50 hover:text-text"
              >
                Change how the group scores
              </button>
            ) : (
              <div className="mt-4 rounded-2xl border border-coral/30 bg-coral/5 p-3.5">
                <TasteModePicker
                  value={modeDraft}
                  onChange={setModeDraft}
                  disabled={modeBusy}
                />
                <p className="mt-3 text-[13px] leading-snug text-muted">
                  Switching resets everyone&apos;s rubric for this group to the new set. Past
                  rounds keep the rubric they were scored under.
                </p>
                {modeError && (
                  <p role="alert" className="mt-2 text-[13px] leading-snug text-coral">
                    {modeError}
                  </p>
                )}
                <div className="mt-3 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setModeDraft(null)
                      setModeError(null)
                    }}
                    className="rounded-full px-3 py-2 font-mono text-[10px] uppercase tracking-wide text-muted hover:text-text"
                  >
                    Keep {TASTE_MODES[group.tasteMode].plural}
                  </button>
                  <button
                    type="button"
                    disabled={modeBusy || modeDraft === group.tasteMode}
                    onClick={() => void handleSwitchMode()}
                    className="rounded-full bg-coral/90 px-3.5 py-2 text-[12px] font-bold text-bg transition-transform active:scale-[0.98] disabled:opacity-50"
                  >
                    {modeBusy ? 'Switching…' : `Switch to ${TASTE_MODES[modeDraft].plural}`}
                  </button>
                </div>
              </div>
            ))}
          <GroupGenreRule key={`genre:${group.id}`} group={group} isOwner={isOwner} onChanged={onGroupsChanged} />
        </div>
      </section>

      {/* ---- Round games: the fight and the best take ---- */}
      <GroupGamesSettings key={`games:${group.id}`} group={group} isOwner={isOwner} onChanged={onGroupsChanged} />

      {/* ---- The group's mashed rubric (compact) + editor toggle ---- */}
      <section className="mp-rise mt-7" style={{ animationDelay: '120ms' }}>
        <div className="mb-3 flex items-baseline justify-between px-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            Group rubric
          </p>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-teal">
            {editOpen && dirty ? 'Preview' : 'Mashed'}
          </p>
        </div>
        {editOpen && dirty && (
          // This card silently re-mashes your unsaved dragging. Say so, or the
          // numbers look like they changed for the whole group already.
          <p className="mb-2 px-2 text-[12px] leading-snug text-gold">
            Previewing your unsaved changes. Nobody else sees this until you save.
          </p>
        )}
        <div className="mp-card rounded-[26px] px-5 py-1">
          {rows === null && rubricError ? (
            // Used to say "Loading…" forever, with the reason hidden inside
            // the editor below.
            <div className="py-4">
              <p role="alert" className="text-[13px] leading-snug text-coral">
                {rubricError}
              </p>
              <button
                type="button"
                onClick={() => void loadRubrics()}
                className="mt-2 min-h-11 rounded-full border border-line px-5 text-[12px] font-semibold text-muted transition-colors hover:text-text active:bg-surface-2"
              >
                Try again
              </button>
            </div>
          ) : effective.length === 0 ? (
            <p className="py-4 text-[13px] text-muted">Loading…</p>
          ) : (
            effective.map((row, i) => (
              <div key={row.key} className={`py-3 ${i > 0 ? 'border-t border-line/50' : ''}`}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 truncate text-[13px] font-medium">{row.label}</p>
                  <span className="shrink-0 tabular font-mono text-[13px] font-semibold text-teal">
                    {/* The answer to "why is my favourite category so small?" */}
                    {!isCasual && myWeights !== null && (
                      <span className="font-normal text-muted">
                        you {myWeights.get(row.key) ?? 0}{' '}
                        <span aria-label="becomes">→</span>{' '}
                      </span>
                    )}
                    {row.weight}
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${(row.weight / effectiveMax) * 100}%`,
                      backgroundImage: 'linear-gradient(90deg, #3FA9A2, #6FE3DB)',
                    }}
                  />
                </div>
              </div>
            ))
          )}
        </div>
        {/* The one place the mash is explained. With nobody to divide by it
            read "all 1 member, about 1× smaller", so a solo group skips it. */}
        {(isCasual || others.length > 0) && (
          <p className="mt-3 px-2 text-[13px] leading-snug text-muted">
            {isCasual
              ? 'Every member scores these three, and a genre night adds its own category on top.'
              : `Every category is divided by all ${others.length + 1} members, whether or not they carry it, so a category only you picked lands about ${others.length + 1}× smaller than you set it.`}
          </p>
        )}
        {!isCasual && (
          // The single most common misread: these look like percentages.
          <p className={`${others.length > 0 ? 'mt-1.5' : 'mt-3'} px-2 text-[13px] leading-snug text-muted`}>
            Only the ratios matter. Sliding everything up changes nothing.
          </p>
        )}
        <CategoryLegend entries={effective} className="mt-3 px-2" />
        {!isCasual && (
          <button
            type="button"
            onClick={() => setEditOpen((o) => !o)}
            aria-expanded={editOpen}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-full border border-line py-2.5 text-[12px] font-semibold text-muted transition-colors hover:border-teal/50 hover:text-text"
          >
            {editOpen ? 'Hide editor' : 'Edit my rubric'}
            {!editOpen && dirty && <span className="text-gold">unsaved</span>}
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 transition-transform ${editOpen ? 'rotate-180' : ''}`} aria-hidden>
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        )}
      </section>

      {/* ---- Your rubric (Cinephile groups only; collapsed by default) ---- */}
      {editOpen && !isCasual && (
      <section id="group-rubric-editor" className="mp-rise mt-5 scroll-mt-5">
        <div className="mb-3 flex items-baseline justify-between px-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            My rubric for this group
          </p>
          <p className="tabular font-mono text-[10px] text-muted">
            total <span className={total === 0 ? 'text-coral' : 'text-text'}>{total}</span>
          </p>
        </div>

        {/* ---- pick a saved starting point before editing the sliders ---- */}
        <div className="mt-4">
          <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">
            Start from a saved rubric
          </p>
          <p className="mb-2 px-1 text-[12px] leading-snug text-muted">
            Loads categories and weights into this editor. Tap Save my rubric to apply them to future rounds.
          </p>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
              {confirmReset ? (
                // Was a one-tap wipe of unsaved edits; every other destructive
                // action in this screen confirms first.
                <div className="flex flex-1 items-center gap-1.5 rounded-xl border border-gold/40 bg-gold/5 px-3 py-1.5">
                  <p className="min-w-0 flex-1 text-[12px] leading-snug text-muted">
                    Replace your sliders with the app default?
                  </p>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="shrink-0 rounded-full px-2 py-1 font-mono text-[10px] uppercase tracking-wide text-muted hover:text-text"
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRows(defaultRubricRows())
                      setConfirmReset(false)
                    }}
                    className="shrink-0 rounded-full border border-gold/50 bg-gold/10 px-2.5 py-1 text-[11px] font-semibold text-gold"
                  >
                    Replace
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy || rows === null}
                  onClick={() => (dirty ? setConfirmReset(true) : setRows(defaultRubricRows()))}
                  className="flex-1 rounded-xl border border-line bg-surface-2 px-3 py-2 text-left text-[12px] font-semibold text-muted transition-colors hover:border-teal/50 hover:text-text disabled:opacity-50"
                >
                  App default
                </button>
              )}
            </div>
            {presets.map((p) =>
              confirmApplyPreset === p.id ? (
                <div
                  key={p.id}
                  className="flex items-center gap-1.5 rounded-xl border border-gold/40 bg-gold/5 px-3 py-1.5"
                >
                  <p className="min-w-0 flex-1 text-[12px] leading-snug text-muted">
                    Replace your unsaved sliders with “{p.name}”?
                  </p>
                  <button
                    type="button"
                    onClick={() => setConfirmApplyPreset(null)}
                    className="shrink-0 rounded-full px-2 py-1 font-mono text-[10px] uppercase tracking-wide text-muted hover:text-text"
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRows(p.rows.map((r) => ({ ...r })))
                      setConfirmApplyPreset(null)
                    }}
                    className="shrink-0 rounded-full border border-gold/50 bg-gold/10 px-2.5 py-1 text-[11px] font-semibold text-gold"
                  >
                    Replace
                  </button>
                </div>
              ) : (
              <div key={p.id} className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy || presetBusy}
                  // Same destructive replacement as "App default" above, so
                  // it goes through the same dirty guard.
                  onClick={() =>
                    dirty
                      ? setConfirmApplyPreset(p.id)
                      : setRows(p.rows.map((r) => ({ ...r })))
                  }
                  className="min-h-11 min-w-0 flex-1 truncate rounded-xl border border-line bg-surface-2 px-3 py-2 text-left text-[12px] font-semibold transition-colors hover:border-teal/50 active:bg-surface disabled:opacity-50"
                >
                  Load {p.name}
                </button>
              </div>
              ),
            )}
          </div>

        </div>

        <div className="mp-card mt-4 rounded-[26px] p-5">
          {rows === null ? <p className="text-[13px] text-muted">{rubricError ?? 'Loading rubric…'}</p> : <RubricRowsEditor rows={rows} onChange={setRows} disabled={busy} />}
        </div>

        {error && (
          <p role="alert" className="mt-3 px-2 text-[13px] leading-snug text-coral">
            {error}
          </p>
        )}

        {/* The primary action sits right under the sliders it saves. The copy
            link and the note about the favourite come after it. */}
        {justSaved ? (
          <div className="mt-4 w-full rounded-full border border-teal/30 bg-teal/10 py-3 text-center text-[13px] font-bold text-teal">
            Saved ✓
          </div>
        ) : (
          <CtaButton
            tone="teal"
            disabled={busy || !dirty || total === 0}
            onClick={() => void handleSave()}
            className="mt-4 w-full py-3 text-[13px] disabled:opacity-45"
          >
            {busy ? 'Saving…' : 'Save my rubric'}
          </CtaButton>
        )}

        <div className="mt-4">
          {showSavePreset ? (
            <div className="mt-2 flex items-center gap-1.5">
              <input
                type="text"
                autoFocus
                maxLength={40}
                aria-label="Name for your personal rubric copy"
                placeholder="Preset name…"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                className={`flex-1 ${fieldClassSm}`}
              />
              <button
                type="button"
                disabled={presetBusy || busy || presetName.trim().length === 0 || total === 0}
                onClick={() => void handleSavePreset()}
                className="shrink-0 rounded-full border border-teal/40 bg-teal/10 px-3.5 py-2 text-[12px] font-semibold text-teal disabled:opacity-50"
              >
                {presetBusy ? 'Saving…' : 'Save'}
              </button>
              <button
                type="button"
                aria-label="Cancel saving a personal rubric copy"
                onClick={() => {
                  setShowSavePreset(false)
                  setPresetName('')
                }}
                className="shrink-0 rounded-full px-2 py-2 font-mono text-[10px] uppercase text-muted hover:text-text"
              >
                ✕
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={rows === null || busy || total === 0}
              onClick={() => setShowSavePreset(true)}
              className="mt-2 w-full rounded-xl border border-dashed border-line px-3 py-2 text-[12px] font-semibold text-muted transition-colors hover:border-teal/50 hover:text-text disabled:opacity-50"
            >
              + Save a copy to personal rubrics
            </button>
          )}
          <p className="mt-2 px-1 text-[12px] leading-snug text-muted">
            Your ★ favorite is used when you join or create a {TASTE_MODES.buff.plural} group. Edit, rename, and organize saved rubrics on Profile → Personal rubrics.
          </p>
        </div>
      </section>
      )}

      {/* ---- Who can find and join: beside Members, since both answer who is
          in the group ---- */}
      {isOwner && <GroupDiscoverySettings key={group.id} groupId={group.id} />}

      {/* ---- Members + settings: the admin corner, deliberately last ---- */}
      <section ref={manageRef} className="mp-rise mt-7 scroll-mt-4" style={{ animationDelay: '180ms' }}>
        <div className="mb-3 flex items-baseline justify-between px-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            Members <span className="tabular ml-1 font-mono text-[10px]">{members.length || ''}</span>
          </p>
          {/* Owners only: for a member this pill opened onto a single Leave
              button, which now sits under the list. The pill keeps its size;
              the button around it is the 44px target (-my-2 keeps the row's
              height). */}
          {isOwner && (
            <button
              type="button"
              onClick={() => {
                setManageOpen((o) => !o)
                setConfirmRemoveId(null)
                setConfirmEnd(false)
                setManageError(null)
                setNewName(group.name)
              }}
              aria-expanded={manageOpen}
              className="group -my-2 flex min-h-11 items-center"
            >
              <span
                className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] transition-colors ${
                  manageOpen
                    ? 'border-teal/40 bg-teal/10 text-teal'
                    : 'border-line text-muted group-hover:text-text'
                }`}
              >
                <GearIcon size={11} />
                {/* NOT "Settings": the header pill owns that word. This one
                    only opens rename / remove / delete. */}
                {manageOpen ? 'Done' : 'Manage'}
              </span>
            </button>
          )}
        </div>
        <div className="mp-card rounded-[26px] px-4">
          {/* Adding sits where the members are. It opens the same disclosure as
              the pill at the top of the page, so go up to it. */}
          {isOwner && (
            <button
              type="button"
              aria-expanded={showAdd}
              aria-controls="group-add-friends"
              onClick={() => {
                setShowAdd(true)
                window.scrollTo(0, 0)
              }}
              className="flex min-h-11 w-full items-center border-b border-line/50 py-3.5 text-left text-[13px] font-semibold text-teal"
            >
              + Add friends
            </button>
          )}
          <ul>
            {members.map((m, i) => {
              const isYou = m.userId === userId
              const removable = manageOpen && isOwner && !isYou && m.role !== 'owner'
              return (
                <li
                  key={m.userId}
                  className={`py-3.5 ${i > 0 ? 'border-t border-line/50' : ''}`}
                >
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={isYou}
                      onClick={() => !isYou && onOpenUser(m.userId)}
                      className="group -mx-1 flex min-w-0 flex-1 items-center gap-3 rounded-xl px-1 py-1 text-left transition-colors active:bg-surface-2 disabled:cursor-default disabled:active:bg-transparent"
                    >
                      <Avatar
                        avatarKey={m.avatarKey}
                        displayName={m.displayName}
                        color={AVATAR_PALETTE[i % AVATAR_PALETTE.length]}
                        size={36}
                        className="transition-transform group-active:scale-95"
                      />
                      <span className={`min-w-0 flex-1 truncate text-[14px] font-medium ${isYou ? '' : 'transition-colors group-hover:text-teal'}`}>
                        {m.displayName}
                        {isYou && <span className="ml-1.5 text-muted">(you)</span>}
                      </span>
                    </button>
                    {credFlair(cred.get(m.userId) ?? 0) && (
                      <span className="shrink-0 rounded-full border border-gold/30 bg-gold/10 px-2.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-gold">
                        {credFlair(cred.get(m.userId) ?? 0)}
                      </span>
                    )}
                    {m.role === 'owner' && (
                      <span className="shrink-0 rounded-full border border-line bg-surface-2 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-muted">
                        Owner
                      </span>
                    )}
                    {removable && (
                      <button
                        type="button"
                        disabled={manageBusy}
                        onClick={() =>
                          setConfirmRemoveId((prev) => (prev === m.userId ? null : m.userId))
                        }
                        aria-label={`Remove ${m.displayName}`}
                        // the 32px circle keeps its look inside a 44px target
                        className="group -mr-1.5 grid h-11 w-11 shrink-0 place-items-center disabled:opacity-50"
                      >
                        <span className="grid h-8 w-8 place-items-center rounded-full border border-line text-muted transition-colors group-hover:border-coral/50 group-hover:text-coral">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                            <path d="M6 6l12 12M18 6 6 18" />
                          </svg>
                        </span>
                      </button>
                    )}
                  </div>
                  {removable && confirmRemoveId === m.userId && (
                    <div className="mt-2.5 flex items-center justify-between gap-3 rounded-2xl border border-coral/30 bg-coral/5 px-3.5 py-2.5">
                      <p className="text-[13px] leading-snug text-muted">
                        Remove {m.displayName}? Their scores on past reveals stay in the log.
                      </p>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveId(null)}
                          className="rounded-full px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wide text-muted hover:text-text"
                        >
                          Keep
                        </button>
                        <button
                          type="button"
                          disabled={manageBusy}
                          onClick={() => void handleRemoveMember(m.userId)}
                          className="rounded-full bg-coral/90 px-3 py-1.5 text-[12px] font-bold text-bg transition-transform active:scale-[0.98] disabled:opacity-60"
                        >
                          {manageBusy ? 'Removing…' : 'Remove'}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
            {members.length === 0 && (
              <li className="py-3.5 text-[13px] text-muted">Loading members…</li>
            )}
          </ul>
        </div>

        {/* ---- owner: the manage panel (rename, delete). Member: the one
            thing it ever held for them, Leave, straight under the list ---- */}
        {(manageOpen || !isOwner) && (
          <div className={isOwner ? 'mp-rise mt-4' : undefined}>
            {isOwner && (
              <div className="mp-card rounded-2xl p-4">
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">
                  Group name
                </p>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    maxLength={80}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    aria-label="Group name"
                    className={`flex-1 ${fieldClassSm}`}
                  />
                  <button
                    type="button"
                    disabled={
                      manageBusy || newName.trim().length === 0 || newName.trim() === group.name
                    }
                    onClick={() => void handleRename()}
                    className="shrink-0 rounded-full border border-teal/40 bg-teal/10 px-3.5 py-2 text-[12px] font-semibold text-teal disabled:opacity-50"
                  >
                    {manageBusy ? 'Saving…' : renamed ? 'Saved ✓' : 'Rename'}
                  </button>
                </div>
              </div>
            )}

            {!confirmEnd ? (
              <button
                type="button"
                disabled={manageBusy}
                onClick={() => setConfirmEnd(true)}
                className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-line py-2.5 text-[12px] font-semibold text-muted transition-colors hover:border-coral/50 hover:text-coral disabled:opacity-50"
              >
                {isOwner ? 'Delete this group' : `Leave ${group.name}`}
              </button>
            ) : (
              <div className="mt-3 rounded-2xl border border-coral/30 bg-coral/5 p-4">
                <p className="text-[13px] font-semibold leading-snug">
                  {isOwner ? `Delete ${group.name} for everyone?` : `Leave ${group.name}?`}
                </p>
                <p className="mt-1 text-[13px] leading-snug text-muted">
                  {isOwner
                    ? 'Every round, reveal, and rubric goes with it. There is no undo.'
                    : 'Your scores on past reveals stay. The owner can add you back later.'}
                </p>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmEnd(false)}
                    className="flex-1 rounded-full border border-line py-2.5 text-[12px] font-semibold text-muted transition-colors hover:text-text"
                  >
                    {isOwner ? 'Keep it' : 'Stay'}
                  </button>
                  <button
                    type="button"
                    disabled={manageBusy}
                    onClick={() => void handleEndMembership()}
                    className="flex-1 rounded-full bg-coral/90 py-2.5 text-[12px] font-bold text-bg transition-transform active:scale-[0.98] disabled:opacity-60"
                  >
                    {manageBusy
                      ? isOwner
                        ? 'Deleting…'
                        : 'Leaving…'
                      : isOwner
                        ? 'Delete for good'
                        : 'Leave group'}
                  </button>
                </div>
              </div>
            )}

            {isOwner && (
              <p className="mt-2 px-2 text-[12px] leading-snug text-muted">
                Owners can't leave their own group; deleting it is the way out.
              </p>
            )}
            {manageError && (
              <p role="alert" className="mt-2 px-2 text-[13px] leading-snug text-coral">
                {manageError}
              </p>
            )}
          </div>
        )}
      </section>
      {/* The header's Done is a long scroll away by now. */}
      <button
        type="button"
        onClick={() => {
          setSettingsOpen(false)
          window.scrollTo(0, 0)
        }}
        className="mt-8 min-h-12 w-full rounded-full border border-line text-[14px] font-semibold text-text transition-colors hover:border-teal/50 active:bg-surface-2"
      >
        Done, back to the round
      </button>
      </div>
      )}
    </div>
  )
}
