import { useEffect, useState } from 'react'
import {
  createPlaylist,
  fetchMyAvatarKey,
  fetchMyFriends,
  fetchMyPlaylists,
  fetchMyRubricPresets,
  fetchMySavedTitles,
  fetchMyScale,
  fetchMyTasteMode,
} from '../lib/api'
import type { FriendInfo, GroupInfo, PlaylistSummary, SavedTitle, ScoredTitle, UserRubricPreset } from '../lib/api'
import { Avatar } from '../components/avatars'
import { FilmScale } from '../components/FilmScale'
import { FitTitle } from '../components/FitTitle'
import { LoadingCards } from '../components/Moments'
import { PlaylistCard } from '../components/PlaylistCard'
import { PosterGrid } from '../components/PosterGrid'
import { Sticker } from '../components/Sticker'
import { TokenCoin } from '../components/Tokens'
import { YouSettings } from '../components/YouSettings'
import type { YouSetting } from '../components/YouSettings'
import { Action, Chevron, CtaButton, PlusIcon, Problem, SectionTitle, SettingsButton, fieldClass } from '../components/ui'
import { useSettingLines } from '../hooks/useSettingLines'
import { colorForUser } from '../lib/palette'
import { tokenCount } from '../lib/rewards'
import { useRewards } from '../lib/rewardsStore'
import { rubricLine, rubricRowsForMode } from '../lib/rubricCatalog'
import type { TasteMode } from '../lib/rubricCatalog'
import type { OpenTitle } from '../lib/urlState'

/**
 * The fetches behind this screen, named so one that fails can say so. They
 * used to share one Promise.all: a single rejection threw away the ones that
 * worked, and every shelf then read "Nothing yet".
 */
type LoadPart = 'scale' | 'saved' | 'lists' | 'friends' | 'face' | 'mode' | 'rubrics'
const ALL_PARTS: readonly LoadPart[] = ['scale', 'saved', 'lists', 'friends', 'face', 'mode', 'rubrics']

/** One row of saved films; the rest unfold. */
const SAVED_CAP = 3

interface ProfileScreenProps {
  userId: string
  displayName: string
  groups: GroupInfo[]
  activeGroupId: string | null
  onOpenTitle: OpenTitle
  onOpenUser: (userId: string) => void
  onOpenPlaylist: (playlistId: string) => void
  /** Somewhere to find a first film. */
  onDiscover: () => void
  /** That group's page, with the way to add someone open. */
  onAddPeople: (groupId: string) => void
  onCreateGroup: () => void
  /** The display name or face changed; refresh whatever caches it. */
  onNameChanged: () => void
  /** Group visibility flipped; refetch the group list. */
  onGroupsChanged: () => Promise<void>
  /** Run the walkthrough again. */
  onReplayTour: () => void
  onRestartSetup: () => void
  /** Open the reports. Only ever shown to moderators. */
  onOpenModeration: () => void
  /** Open your tokens (only shown while they are switched on). */
  onOpenRewards: () => void
}

/**
 * You: your name, your films on the scale you put them on, what you saved,
 * your lists and your people. How the app treats you is in Settings, which is
 * the same corner and the same kind of list a group has.
 */
export function ProfileScreen({
  userId,
  displayName,
  groups,
  activeGroupId,
  onOpenTitle,
  onOpenUser,
  onOpenPlaylist,
  onDiscover,
  onAddPeople,
  onCreateGroup,
  onNameChanged,
  onGroupsChanged,
  onReplayTour,
  onRestartSetup,
  onOpenModeration,
  onOpenRewards,
}: ProfileScreenProps) {
  const rewards = useRewards(userId)
  const [scale, setScale] = useState<ScoredTitle[]>([])
  const [saved, setSaved] = useState<SavedTitle[]>([])
  const [lists, setLists] = useState<PlaylistSummary[]>([])
  const [friends, setFriends] = useState<FriendInfo[]>([])
  const [presets, setPresets] = useState<UserRubricPreset[]>([])
  const [mode, setMode] = useState<TasteMode | null>(null)
  const [avatarKey, setAvatarKey] = useState<string | null | undefined>(undefined)
  const [name, setName] = useState(displayName)
  useEffect(() => setName(displayName), [displayName])

  // What the load fetches: everything on arrival, then only the parts that
  // failed when Try again is tapped, so a retry leaves alone what loaded.
  const [loading, setLoading] = useState(true)
  const [loadParts, setLoadParts] = useState<readonly LoadPart[]>(ALL_PARTS)
  const [failed, setFailed] = useState<readonly LoadPart[]>([])
  const retry = () => setLoadParts([...failed])
  const stateOf = (part: LoadPart): 'loading' | 'failed' | 'ready' =>
    loading && loadParts.includes(part) ? 'loading' : failed.includes(part) ? 'failed' : 'ready'
  /** A fetch outside the load settled one part: keep its section honest. */
  const mark = (part: LoadPart, ok: boolean) =>
    setFailed((prev) => (ok ? prev.filter((p) => p !== part) : prev.includes(part) ? prev : [...prev, part]))

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    function keep<T>(set: (value: T) => void) {
      return (value: T) => {
        if (!cancelled) set(value)
      }
    }
    const fetches: Record<LoadPart, () => Promise<void>> = {
      scale: () => fetchMyTasteMode(userId).then((m) => fetchMyScale(userId, m)).then(keep(setScale)),
      saved: () => fetchMySavedTitles(userId).then(keep(setSaved)),
      lists: () => fetchMyPlaylists(userId).then(keep(setLists)),
      friends: () => fetchMyFriends(userId).then(keep(setFriends)),
      face: () => fetchMyAvatarKey(userId).then(keep(setAvatarKey)),
      mode: () => fetchMyTasteMode(userId).then(keep(setMode)),
      rubrics: () => fetchMyRubricPresets(userId).then(keep(setPresets)),
    }
    // allSettled, so each fetch stands alone: what loads is kept, and what
    // fails is named instead of every list being painted empty.
    void Promise.allSettled(loadParts.map((part) => fetches[part]())).then((results) => {
      if (cancelled) return
      const gone = loadParts.filter((_, i) => results[i].status === 'rejected')
      setFailed((prev) => [...prev.filter((part) => !loadParts.includes(part)), ...gone])
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [userId, loadParts])

  // ---- settings ----
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Once opened it stays, put away: a rubric half edited in there is still
  // half edited when you come back.
  const [settingsSeen, setSettingsSeen] = useState(false)
  const { line, setOpenKey } = useSettingLines<YouSetting>()
  function openSettings(at: YouSetting | null) {
    setOpenKey(at)
    setSettingsOpen(true)
    setSettingsSeen(true)
    window.scrollTo(0, 0)
  }
  function toggleSettings() {
    if (!settingsOpen) return openSettings(null)
    setSettingsOpen(false)
    // a rubric made in there may be the one the page quotes
    void fetchMyRubricPresets(userId)
      .then(setPresets)
      .catch(() => {})
    window.scrollTo(0, 0)
  }

  const favorite = presets.find((p) => p.isFavorite)
  const owned = groups.filter((g) => g.role === 'owner')
  const mine = owned.find((g) => g.id === activeGroupId) ?? owned[0]

  return (
    <div>
      <header className="pt-safe">
        <div className="flex items-start justify-between gap-3">
          {settingsOpen ? (
            <h1 className="t-h1">Settings</h1>
          ) : (
            <button type="button" aria-label="Change your face" onClick={() => openSettings('face')} className="active:opacity-80">
              <Avatar avatarKey={avatarKey} displayName={name} color={colorForUser(userId)} size={136} />
            </button>
          )}
          <SettingsButton open={settingsOpen} onClick={toggleSettings} />
        </div>
      </header>

      {settingsSeen && (
        <div hidden={!settingsOpen}>
          <YouSettings
            userId={userId}
            name={name}
            avatarKey={avatarKey}
            mode={mode}
            modeFailed={stateOf('mode') === 'failed'}
            groups={groups}
            line={line}
            onClose={() => setOpenKey(null)}
            onRenamed={(next) => {
              setName(next)
              onNameChanged()
            }}
            onFace={(key) => {
              setAvatarKey(key)
              mark('face', true)
              onNameChanged()
            }}
            onMode={setMode}
            onRetryMode={retry}
            onGroupsChanged={onGroupsChanged}
            onOpenUser={onOpenUser}
            onReplayTour={onReplayTour}
            onRestartSetup={onRestartSetup}
            onOpenModeration={onOpenModeration}
          />
        </div>
      )}

      {/* Collapsed, not unmounted: see GroupScreen. */}
      <div className={settingsOpen ? 'relative invisible h-0 overflow-hidden' : undefined}>
        <div className="flex flex-col gap-12 pt-4">
          <div>
            <FitTitle maxSize={132}>{name}</FitTitle>
            {mode !== null && stateOf('rubrics') === 'ready' && (
              <Action onClick={() => openSettings('score')} className="mt-5">
                {rubricLine(mode === 'buff' && favorite ? favorite.rows : rubricRowsForMode(mode))}
              </Action>
            )}
            {/* Private: only you see your balance. Off with the `rewards` flag. */}
            {rewards?.enabled && (
              <Action onClick={onOpenRewards}>
                <span className="flex items-center gap-3">
                  <TokenCoin size={22} /> {tokenCount(rewards.balance)}
                  {!rewards.claimedToday && ", and today's is ready"}
                </span>
              </Action>
            )}
          </div>

          {stateOf('scale') === 'loading' ? (
            <LoadingCards label="Getting your films…" />
          ) : stateOf('scale') === 'failed' ? (
            <section>
              <SectionTitle>Your scale</SectionTitle>
              <Problem className="bleed-x" onRetry={retry}>
                Your films could not load.
              </Problem>
            </section>
          ) : scale.length === 0 ? (
            <section>
              <Sticker name="popcorn" className="mb-4 h-32" />
              <SectionTitle note="Score a film and it stands here, on the number you gave it.">Nothing scored yet</SectionTitle>
              <CtaButton bleed arrow onClick={onDiscover}>
                Find a film
              </CtaButton>
            </section>
          ) : (
            <FilmScale films={scale} onOpenTitle={onOpenTitle} />
          )}

          <Saved items={saved} state={stateOf('saved')} onRetry={retry} onOpenTitle={onOpenTitle} />

          <Lists
            userId={userId}
            lists={lists}
            state={stateOf('lists')}
            onRetry={retry}
            onOpenPlaylist={onOpenPlaylist}
            onLists={(next) => {
              if (next) setLists(next)
              mark('lists', next !== null)
            }}
          />

          <section>
            <SectionTitle note={friends.length > 0 ? 'Everyone you share a group with.' : undefined}>Your people</SectionTitle>
            {stateOf('friends') === 'failed' ? (
              <Problem className="bleed-x" onRetry={retry}>
                Your people could not load.
              </Problem>
            ) : friends.length > 0 ? (
              <ul className="bleed-x flex gap-4 overflow-x-auto px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {friends.map((f) => (
                  <li key={f.userId} className="shrink-0">
                    <button type="button" onClick={() => onOpenUser(f.userId)} className="flex w-[84px] flex-col items-center gap-2 active:opacity-70">
                      <Avatar avatarKey={f.avatarKey} displayName={f.displayName} color={colorForUser(f.userId)} size={84} />
                      <span className="t-small w-full truncate text-center">{f.displayName}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              stateOf('friends') === 'ready' && <p className="t-body text-muted">Nobody yet. Whoever you share a group with shows up here.</p>
            )}
            {mine ? (
              <Action icon={<PlusIcon />} onClick={() => onAddPeople(mine.id)} className="mt-3">
                Add someone to {mine.name}
              </Action>
            ) : (
              <Action icon={<PlusIcon />} onClick={onCreateGroup} className="mt-3">
                Start a group of your own
              </Action>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

type PartState = 'loading' | 'failed' | 'ready'

/** What you mean to watch. First after your films: it is the one opened weekly. */
function Saved({ items, state, onRetry, onOpenTitle }: { items: SavedTitle[]; state: PartState; onRetry: () => void; onOpenTitle: OpenTitle }) {
  const [all, setAll] = useState(false)
  return (
    <section>
      <SectionTitle>Saved for later</SectionTitle>
      {state === 'failed' ? (
        <Problem className="bleed-x" onRetry={onRetry}>
          What you saved could not load.
        </Problem>
      ) : items.length > 0 ? (
        <>
          <PosterGrid items={all ? items : items.slice(0, SAVED_CAP)} onOpenTitle={onOpenTitle} />
          {items.length > SAVED_CAP && (
            <Action expanded={all} icon={<Chevron open={all} />} onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `All ${items.length}`}
            </Action>
          )}
        </>
      ) : (
        state === 'ready' && <p className="t-body text-muted">Nothing yet. Save a film on its page and it waits here.</p>
      )}
    </section>
  )
}

function Lists({
  userId,
  lists,
  state,
  onRetry,
  onOpenPlaylist,
  onLists,
}: {
  userId: string
  lists: PlaylistSummary[]
  state: PartState
  onRetry: () => void
  onOpenPlaylist: (playlistId: string) => void
  /** The lists as they are now, or null when they could not be read again. */
  onLists: (lists: PlaylistSummary[] | null) => void
}) {
  const [making, setMaking] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  function close() {
    setMaking(false)
    setName('')
    setFailed(false)
  }

  async function make() {
    if (busy || name.trim().length === 0) return
    setBusy(true)
    setFailed(false)
    try {
      await createPlaylist(userId, name.trim())
    } catch {
      setFailed(true)
      setBusy(false)
      return
    }
    // Made. Only the refresh can fail from here, and it must not read as a
    // failed create: a retry would make a second list with the same name.
    onLists(await fetchMyPlaylists(userId).catch(() => null))
    close()
    setBusy(false)
  }

  return (
    <section>
      <SectionTitle>Your lists</SectionTitle>
      {state === 'failed' && (
        <Problem className="bleed-x" onRetry={onRetry}>
          Your lists could not load.
        </Problem>
      )}
      {lists.length > 0 ? (
        <ul className="bleed-x flex flex-col gap-0.5">
          {lists.map((p) => (
            <li key={p.id}>
              <PlaylistCard
                name={p.name}
                itemCount={p.itemCount}
                posters={p.posters}
                description={p.description}
                visibility={p.isPublic ? 'public' : 'private'}
                onOpen={() => onOpenPlaylist(p.id)}
              />
            </li>
          ))}
        </ul>
      ) : (
        !making && state === 'ready' && <p className="t-body text-muted">Films for a rainy day, horror for October, ones to argue about.</p>
      )}
      {making ? (
        <form
          className="mp-rise bleed-x mt-0.5"
          onSubmit={(e) => {
            e.preventDefault()
            void make()
          }}
        >
          <input
            type="text"
            autoFocus
            maxLength={80}
            aria-label="List name"
            placeholder="Name it"
            value={name}
            onChange={(e) => setName(e.target.value)}
            data-size="lg"
            className={fieldClass}
          />
          {failed && <Problem>The list could not be made. Try again.</Problem>}
          <div className="mt-0.5 flex gap-0.5">
            <CtaButton tone="quiet" disabled={busy} onClick={close}>
              Cancel
            </CtaButton>
            <CtaButton type="submit" disabled={busy || name.trim().length === 0}>
              {busy ? 'Making it…' : 'Make the list'}
            </CtaButton>
          </div>
        </form>
      ) : (
        <Action icon={<PlusIcon />} onClick={() => setMaking(true)}>
          New list
        </Action>
      )}
    </section>
  )
}
