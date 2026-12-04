import { useEffect, useRef, useState } from 'react'
import {
  addTitleToPlaylist,
  backdropUrl,
  createPlaylist,
  deleteGlobalRating,
  fetchModeHistogram,
  fetchModeScores,
  fetchMyGenreRubrics,
  fetchMyGenreRule,
  fetchMyGlobalRating,
  fetchMyTasteMode,
  fetchAddablePlaylists,
  fetchMyPlaylistsContaining,
  fetchSavedTitleId,
  fetchSeasonDetail,
  fetchTitleDetail,
  fetchTitleHistory,
  fetchWatchProviders,
  posterUrl,
  ensureTitleRow,
  removeTitleFromPlaylist,
  saveGlobalRating,
  saveMyGenreRubric,
  saveTitle,
  stillUrl,
  unsaveTitle,
} from '../lib/api'
import type {
  GroupInfo,
  GroupRubricRow,
  ModeScores,
  NewTitle,
  PlaylistSummary,
  SeasonDetail,
  SessionRubricEntry,
  TitleDetail,
  TitleHistoryEntry,
  TitlePart,
  WatchProviders,
} from '../lib/api'
import { partLabel } from '../lib/titleParts'
import type { CategoryScores } from '../lib/scoring'
import { mashedScore, memberWeightedScore, formatScore } from '../lib/scoring'
import { weightsFromRubric } from '../lib/mapping'
import { soloWeightsFor, TASTE_MODES } from '../lib/rubricCatalog'
import type { TasteMode } from '../lib/rubricCatalog'
import { communityWeights, genreDef, genreForTitle, needsGenrePrompt, soloEntriesFor } from '../lib/genres'
import type { GenreKey, GenreRule } from '../lib/genres'
import { GenrePrompt } from '../components/GenrePrompt'
import { GenreRubricSheet } from '../components/GenreRubricSheet'
import { CommunityHistogram } from '../components/CommunityHistogram'
import { DiscussionSection } from '../components/DiscussionSection'
import { GroupInviteSheet } from '../components/GroupInviteSheet'
import { ShareToChatSheet } from '../components/ShareToChatSheet'
import { LoadingCards } from '../components/Moments'
import { CtaButton, GroupMark, ScoreSliderRow, WhereToWatch, fieldClassSm } from '../components/ui'
import { refreshRewards } from '../lib/rewardsStore'

// Solo ratings follow YOUR taste mode AND the title's genre (lib/genres.ts):
// Normies score the enjoyment-heavy three, Cinephiles the base-seven craft
// rubric, each plus what the genre's standard adds, or a Cinephile's own
// rubric for the genre. A rating keeps the card it was given with. The
// community section shows both crowds' numbers, each on its standard card
// for the title's genre.

interface TitleDetailScreenProps {
  tmdbId: number
  mediaType: 'movie' | 'tv'
  /**
   * A season or an episode of the show (lib/titleParts.ts). It is a title of
   * its own: rated, scored in rounds and discussed apart from the show.
   */
  part?: TitlePart | null
  /** Open a season or episode of this show; null opens the show itself. */
  onOpenPart?: (part: TitlePart | null) => void
  groups: GroupInfo[]
  /** null = signed out: only the public TMDB surface loads (guideline 5.1.1(v)). */
  userId: string | null
  /** Signed out, account actions become one sign-in invitation. */
  onSignIn?: () => void
  /** Reopen a past night's Reveal from the group verdicts list. */
  onOpenSession?: (groupId: string, sessionId: string) => void
  /** Deep link: open the discussion on this group's thread. */
  discussGroupId?: string | null
  /** Deep link: composer placeholder (the reveal's clash headline). */
  discussSeed?: string | null
  onBack: () => void
  /** A round started for this group; the caller navigates to it. */
  onStartedSession: (groupId: string) => void
}

function formatRuntime(minutes: number | null): string | null {
  if (!minutes || minutes <= 0) return null
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `${m}m`
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

function formatRevealed(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

/**
 * TMDB's "2025-01-17" is a calendar date, not an instant: parsed with
 * new Date(string) it is UTC midnight, which is the day before anywhere west
 * of Greenwich. Built from its parts it stays the date TMDB meant.
 */
function formatAirDate(date: string | null): string | null {
  const m = date ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null
  if (!m) return null
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

// What a failed load says: a fixed line beside a "Try again", never a raw error.
const TITLE_LOAD_FAILED = 'Could not load this title. Check your connection and try again.'
const SEASON_LOAD_FAILED = 'Could not load this season. Check your connection and try again.'

// Full TMDB detail page for one title. Lives on the App view-stack (opened from
// Discover, Profile, or a saved list) with its own back button.
export function TitleDetailScreen({
  tmdbId,
  mediaType,
  part = null,
  onOpenPart,
  groups,
  userId,
  onSignIn,
  onOpenSession,
  discussGroupId = null,
  discussSeed = null,
  onBack,
  onStartedSession,
}: TitleDetailScreenProps) {
  const [detail, setDetail] = useState<TitleDetail | null | undefined>(undefined)
  // A season page, or an episode page (its season carries the episodes).
  // Films and shows never load one. A part page never opens without it: a
  // missing season is a failed load (see the load effect).
  const [season, setSeason] = useState<SeasonDetail | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [savedTitleId, setSavedTitleId] = useState<string | null>(null)
  const [celebrateSave, setCelebrateSave] = useState(false)
  // The invite flow always picks its group (recents + search) in this sheet.
  const [inviteOpen, setInviteOpen] = useState(false)
  /** "Send to a chat": pick a conversation and share this title as a card. */
  const [shareOpen, setShareOpen] = useState(false)
  // bumped when a rating changes (it gates the public discussion)
  const [discussionRefresh, setDiscussionRefresh] = useState(0)
  const [history, setHistory] = useState<TitleHistoryEntry[]>([])
  const [watch, setWatch] = useState<WatchProviders | null>(null)
  const [modeScores, setModeScores] = useState<ModeScores | null>(null)
  const [communityBins, setCommunityBins] = useState<number[]>([])
  // The crowd whose bars are on screen, and the chip just tapped whose bars
  // are still loading. The chip moves first; the bars, their header and the
  // mean marker follow what is actually drawn.
  const [histFilter, setHistFilter] = useState<TasteMode | 'all'>('all')
  const [histPending, setHistPending] = useState<TasteMode | 'all' | null>(null)
  // Only the latest histogram request may land.
  const histRequestRef = useRef(0)
  const [myMode, setMyMode] = useState<TasteMode | null>(null)
  const [myScores, setMyScores] = useState<CategoryScores | null>(null)
  // The card my rating was given with (null: a rating from before genre rubrics).
  const [myRubric, setMyRubric] = useState<SessionRubricEntry[] | null>(null)
  const [myGenreRule, setMyGenreRule] = useState<GenreRule>('first')
  // null until loaded, and null when the read failed: unknown is not "never
  // asked". The genre prompt and the rubric editor both wait for a real map,
  // so a saved rubric is never overwritten blind.
  const [myGenreRubrics, setMyGenreRubrics] = useState<Map<GenreKey, GroupRubricRow[] | null> | null>(null)
  const [genreSheet, setGenreSheet] = useState(false)
  const [genreBusy, setGenreBusy] = useState(false)
  const [rating, setRating] = useState(false)
  const [soloScores, setSoloScores] = useState<CategoryScores>({})
  // A first rating saves only once a slider has moved, so a stray tap never
  // files the all-5 default into the community score.
  const [touched, setTouched] = useState(false)
  const [savingRating, setSavingRating] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const communityRef = useRef<HTMLElement | null>(null)
  const [saving, setSaving] = useState(false)
  // The page's own line: a failed load, or a failed Save. Every other failure
  // is reported beside the control that failed.
  const [error, setError] = useState<string | null>(null)
  const [ratingError, setRatingError] = useState<string | null>(null)
  const [genreError, setGenreError] = useState<string | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  // "Try again" on a failed load bumps this, and the load effect runs again.
  const [reloadKey, setReloadKey] = useState(0)

  // ---- add to playlist (lazy: loads when the disclosure opens) ----
  const [listsOpen, setListsOpen] = useState(false)
  const [myLists, setMyLists] = useState<PlaylistSummary[] | null>(null)
  const [containing, setContaining] = useState<Map<string, string>>(new Map())
  const [listBusyId, setListBusyId] = useState<string | null>(null)
  const [newListName, setNewListName] = useState('')
  // Where the new list lives: personal (null) or one of your groups.
  const [newListGroupId, setNewListGroupId] = useState<string | null>(null)

  // The episode, when this page is one (its season carries them all).
  const episode =
    part && part.episode !== null
      ? (season?.episodes.find((e) => e.episodeNumber === part.episode) ?? null)
      : null
  // Effect dependency for the part: its numbers, not the object's identity.
  const partKey = part ? `${part.season}:${part.episode ?? ''}` : ''

  /**
   * What this page IS, as a title to write: the film or show, or one of the
   * show's parts. Every write below goes through it, so a season or episode
   * can never be rated, scored or discussed as its show by accident.
   */
  function titleInput(d: TitleDetail): NewTitle {
    if (!part) {
      return { name: d.name, year: d.year, mediaType: d.mediaType, tmdbId: d.tmdbId, posterPath: d.posterPath }
    }
    return {
      name: d.name,
      year: episode?.year ?? season?.year ?? d.year,
      mediaType: d.mediaType,
      tmdbId: d.tmdbId,
      posterPath: season?.posterPath ?? d.posterPath,
      part: {
        season: part.season,
        episode: part.episode,
        partName: part.episode === null ? (season?.name ?? null) : (episode?.name ?? null),
      },
    }
  }

  // Every handler below writes on your behalf, so each is unreachable signed
  // out (the controls that call them are gated). The guards make that a fact
  // the compiler checks rather than an assumption.
  async function refreshLists() {
    if (userId === null) return
    try {
      const [lists, holds] = await Promise.all([
        // personal playlists + every group's shared watchlists
        fetchAddablePlaylists(userId),
        fetchMyPlaylistsContaining(userId, tmdbId, mediaType),
      ])
      setMyLists(lists)
      setContaining(holds)
    } catch {
      // A failed load is not "you have no playlists": the lists stay unknown
      // and the panel says so, with a retry.
      setMyLists(null)
      setListError('Could not load your playlists.')
    }
  }

  // The panel's first open and its "Try again": the last failure goes while
  // the lists load.
  function loadLists() {
    setListError(null)
    void refreshLists()
  }

  function toggleListsOpen() {
    const next = !listsOpen
    setListsOpen(next)
    if (!next) return
    if (myLists === null) loadLists()
    // reopened with the lists in hand: an old failure is not restated
    else setListError(null)
  }

  async function handleToggleList(playlistId: string) {
    if (!detail || userId === null) return
    setListBusyId(playlistId)
    setListError(null)
    try {
      // Patch local state instead of refetching everything: this sheet only
      // renders names, counts, and membership, all derivable from the toggle.
      const titleId = containing.get(playlistId)
      if (titleId) {
        await removeTitleFromPlaylist(playlistId, titleId)
        setContaining((prev) => {
          const next = new Map(prev)
          next.delete(playlistId)
          return next
        })
        setMyLists((prev) =>
          prev?.map((l) =>
            l.id === playlistId ? { ...l, itemCount: Math.max(0, l.itemCount - 1) } : l,
          ) ?? prev,
        )
      } else {
        const addedId = await addTitleToPlaylist(playlistId, titleInput(detail))
        setContaining((prev) => new Map(prev).set(playlistId, addedId))
        setMyLists((prev) =>
          prev?.map((l) => (l.id === playlistId ? { ...l, itemCount: l.itemCount + 1 } : l)) ??
          prev,
        )
      }
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Could not update that playlist')
    } finally {
      setListBusyId(null)
    }
  }

  async function handleCreateListWithTitle() {
    // Enter in the name field lands here too; the busy check is the guard
    // the disabled button can't provide.
    if (!detail || userId === null || listBusyId !== null) return
    const name = newListName.trim()
    if (name.length === 0) return
    setListBusyId('new')
    setListError(null)
    let created = false
    try {
      const id = await createPlaylist(userId, name, newListGroupId)
      // The playlist exists from here on, whatever happens to the add: the
      // name clears and the lists reload, so a retry cannot make a second one.
      created = true
      setNewListName('')
      await addTitleToPlaylist(id, titleInput(detail))
    } catch (err) {
      setListError(
        created
          ? 'The playlist was created, but this title was not added.'
          : err instanceof Error
            ? err.message
            : 'Could not create the playlist',
      )
    } finally {
      if (created) await refreshLists()
      setListBusyId(null)
    }
  }

  useEffect(() => {
    let cancelled = false
    setDetail(undefined)
    setNotFound(false)
    setError(null)
    setRatingError(null)
    setGenreError(null)
    setListError(null)
    setRating(false)
    setInviteOpen(false)
    setListsOpen(false)
    setMyLists(null)
    setHistFilter('all')
    setHistPending(null)
    // a histogram still in flight belongs to the page before this load
    histRequestRef.current += 1
    setSeason(null)
    // A season or episode page reads its season too, and the season IS that
    // page: its name, year and poster are what a rating files under the part
    // for good. Without it (the read failed, or TMDB has no such season or
    // episode) the load has failed. The show's details never stand in.
    const seasonLoad = part
      ? fetchSeasonDetail(tmdbId, part.season).catch(() => null)
      : Promise.resolve(null)
    const partMissing = (s: SeasonDetail | null) => {
      if (!part) return false
      if (s === null) return true
      const number = part.episode
      return number !== null && !s.episodes.some((e) => e.episodeNumber === number)
    }
    const failLoad = (message: string) => {
      if (cancelled) return
      setDetail(null)
      setError(message)
    }
    // Signed out, every account-scoped read would 401 and reject the whole
    // Promise.all — so browsing loads ONLY the public TMDB surface.
    if (userId === null) {
      Promise.all([
        fetchTitleDetail(tmdbId, mediaType),
        fetchWatchProviders(tmdbId, mediaType).catch(() => null),
        seasonLoad,
      ])
        .then(([d, providers, s]) => {
          if (cancelled) return
          if (d !== null && partMissing(s)) {
            failLoad(SEASON_LOAD_FAILED)
            return
          }
          setDetail(d)
          setSeason(s)
          setNotFound(d === null)
          setWatch(providers)
        })
        .catch(() => failLoad(TITLE_LOAD_FAILED))
      return () => {
        cancelled = true
      }
    }

    // The community numbers are weighed on each mode's standard card for the
    // title's genre, so they start once the title's genres are in.
    const detailLoad = fetchTitleDetail(tmdbId, mediaType)
    // Reads that only decorate the page are tolerant: when one fails, its
    // part of the page starts empty and the title still opens.
    const communityLoad = detailLoad.then((d) => {
      const weights = communityWeights(d?.genreIds ?? [])
      return Promise.all([
        fetchModeScores(tmdbId, mediaType, part, weights).catch(() => null),
        fetchModeHistogram(tmdbId, mediaType, null, part, weights).catch(() => [] as number[]),
      ])
    })
    Promise.all([
      detailLoad,
      fetchSavedTitleId(userId, tmdbId, mediaType, part).catch(() => null),
      fetchTitleHistory(tmdbId, mediaType, part).catch(() => [] as TitleHistoryEntry[]),
      communityLoad.then(([comm]) => comm),
      // My rating and my mode are not tolerant: a wrong default would let a
      // rating I cannot see be overwritten, or one be saved on the wrong rubric.
      fetchMyGlobalRating(userId, tmdbId, mediaType, part),
      communityLoad.then(([, histogram]) => histogram),
      fetchMyTasteMode(userId),
      // playlists hold films and shows only
      part
        ? Promise.resolve(new Map<string, string>())
        : fetchMyPlaylistsContaining(userId, tmdbId, mediaType).catch(
            () => new Map<string, string>(),
          ),
      fetchWatchProviders(tmdbId, mediaType).catch(() => null),
      seasonLoad,
      // an older database has neither; the card then falls back to the standard
      fetchMyGenreRule(userId).catch(() => 'first' as const),
      // Unknown, not empty: an empty map reads as "never asked", which would
      // bring the genre prompt back and let it overwrite a saved rubric.
      fetchMyGenreRubrics(userId).catch(() => null),
    ])
      .then(([d, savedId, hist, comm, mine, histogram, mode, holds, providers, s, rule, genreRubrics]) => {
        if (cancelled) return
        if (d !== null && partMissing(s)) {
          failLoad(SEASON_LOAD_FAILED)
          return
        }
        setDetail(d)
        setSeason(s)
        setNotFound(d === null)
        setSavedTitleId(savedId)
        setHistory(hist)
        setModeScores(comm)
        setMyScores(mine?.scores ?? null)
        setMyRubric(mine?.rubric ?? null)
        setMyGenreRule(rule)
        setMyGenreRubrics(genreRubrics)
        setCommunityBins(histogram)
        setMyMode(mode)
        setContaining(holds)
        setWatch(providers)
      })
      .catch(() => failLoad(TITLE_LOAD_FAILED))
    return () => {
      cancelled = true
    }
    // `part` is read through partKey: its numbers, not the object's identity.
    // reloadKey is "Try again": the same title, loaded once more.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tmdbId, mediaType, userId, partKey, reloadKey])

  async function toggleSave() {
    if (!detail || userId === null) return
    setSaving(true)
    setCelebrateSave(false)
    setError(null)
    try {
      if (savedTitleId) {
        await unsaveTitle(userId, savedTitleId)
        setSavedTitleId(null)
      } else {
        const id = await saveTitle(userId, titleInput(detail))
        setSavedTitleId(id)
        setCelebrateSave(true)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update your list')
    } finally {
      setSaving(false)
    }
  }

  // Your card for this title: your mode, the title's genre (by your rule),
  // and your own rubric for that genre if you made one.
  const mode = myMode ?? 'buff'
  const titleGenreIds = detail?.genreIds ?? []
  const soloGenre = genreForTitle(titleGenreIds, myGenreRule)
  const soloCardFor = (rubrics: Map<GenreKey, GroupRubricRow[] | null> | null) =>
    soloEntriesFor({
      mode,
      genre: soloGenre,
      genreIds: titleGenreIds,
      own: soloGenre ? rubrics?.get(soloGenre) : null,
    })
  const soloRubric = soloCardFor(myGenreRubrics)
  const soloWeights = weightsFromRubric(soloRubric)
  const soloWeightTotal = soloRubric.reduce((sum, e) => sum + e.weight, 0)
  // Your number reads on the card you rated with; older ratings, on your mode's card.
  const myWeights = myRubric ? weightsFromRubric(myRubric) : soloWeightsFor(mode)
  const commWeights = communityWeights(titleGenreIds)
  const askGenre = needsGenrePrompt(soloGenre, myGenreRubrics, mode === 'casual')

  // Your answer to the genre question, or a rubric you just made: the card
  // changes at once (solo, nothing is frozen), keeping the scores you had.
  function applyGenreChoice(genre: GenreKey, rows: GroupRubricRow[] | null) {
    const next = new Map(myGenreRubrics ?? [])
    next.set(genre, rows)
    setMyGenreRubrics(next)
    const card = soloCardFor(next)
    setSoloScores((prev) => Object.fromEntries(card.map((e) => [e.key, prev[e.key] ?? myScores?.[e.key] ?? 5])))
  }

  async function keepStandard(genre: GenreKey) {
    // Unknown rubrics (the read failed) are never written over: the null
    // saved here would erase a rubric this page could not see.
    if (userId === null || myGenreRubrics === null) return
    setGenreBusy(true)
    setGenreError(null)
    try {
      await saveMyGenreRubric(userId, genre, null)
      applyGenreChoice(genre, null)
    } catch (err) {
      setGenreError(err instanceof Error ? err.message : 'Could not save that')
    } finally {
      setGenreBusy(false)
    }
  }

  // The histogram's mean marker follows the active filter; Everyone is the
  // count-weighted blend of the two crowds.
  const histogramMashed = (() => {
    if (!modeScores) return null
    if (histFilter !== 'all') return modeScores[histFilter].mashed
    const parts = [modeScores.casual, modeScores.buff].filter(
      (p): p is { count: number; mashed: number } => p.mashed !== null && p.count > 0,
    )
    const n = parts.reduce((sum, p) => sum + p.count, 0)
    if (n === 0) return null
    return parts.reduce((sum, p) => sum + p.mashed * p.count, 0) / n
  })()

  // The crowds' side of the card (grid, chips, histogram) shows once anyone
  // has rated, and steps aside while your own sliders are open: their numbers
  // never sit above the ones you are about to set.
  const communityCount = (modeScores?.casual.count ?? 0) + (modeScores?.buff.count ?? 0)
  const showCrowds = !rating && communityCount > 0
  // A first rating needs a slider moved; an edit saves as it stands.
  const canSaveRating = myScores !== null || touched

  function openRating() {
    setSoloScores(
      Object.fromEntries(soloRubric.map((e) => [e.key, myScores?.[e.key] ?? 5])),
    )
    // A fresh editor: no slider moved yet, no old failure, and no remove
    // confirm left underneath to pop back after Save or Cancel.
    setTouched(false)
    setRatingError(null)
    setGenreError(null)
    setConfirmRemove(false)
    setRating(true)
  }

  // One loader for the bars. The latest request wins, so a slow answer for an
  // earlier chip never lands under a newer one. The chip moves at once
  // (pending); the bars, their header and the mean marker change together,
  // and a load that fails leaves the chip on the crowd still on screen.
  async function loadHistogram(crowd: TasteMode | 'all') {
    if (userId === null) return
    histRequestRef.current += 1
    const request = histRequestRef.current
    setHistPending(crowd)
    try {
      const bins = await fetchModeHistogram(
        tmdbId,
        mediaType,
        crowd === 'all' ? null : crowd,
        part,
        commWeights,
      )
      if (request !== histRequestRef.current) return
      setCommunityBins(bins)
      setHistFilter(crowd)
    } catch {
      // leave the previous bins; the chips stay usable
    }
    if (request === histRequestRef.current) setHistPending(null)
  }

  // The crowds' numbers after my rating changed. Best effort: the rating is
  // already saved (or gone), so a refresh that fails stays quiet instead of
  // reading as a failed write. The numbers catch up on the next visit.
  async function refreshCommunity() {
    if (userId === null) return
    await Promise.all([
      fetchModeScores(tmdbId, mediaType, part, commWeights)
        .then(setModeScores)
        .catch(() => {}),
      loadHistogram(histFilter),
    ])
  }

  // From the action row or the card: open the solo sliders and bring them
  // into view. Already open, it only scrolls: opening again would reset the
  // sliders in progress.
  function rateFromActions() {
    if (!rating) openRating()
    setTimeout(() => {
      communityRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
  }

  async function handleSaveRating() {
    if (!detail || userId === null || !canSaveRating) return
    setSavingRating(true)
    setRatingError(null)
    try {
      await saveGlobalRating(userId, titleInput(detail), soloScores, soloRubric, soloGenre)
    } catch (err) {
      setRatingError(err instanceof Error ? err.message : 'Could not save your rating')
      return
    } finally {
      setSavingRating(false)
    }
    // Saved: the page changes now. The crowds' numbers follow on their own.
    setMyScores({ ...soloScores })
    setMyRubric(soloRubric)
    setRating(false)
    // the rating gates public discussion; let the section re-check
    setDiscussionRefresh((n) => n + 1)
    // a first solo rating of a film can earn a token
    void refreshRewards(userId)
    await refreshCommunity()
  }

  async function handleRemoveRating() {
    if (userId === null) return
    setSavingRating(true)
    setRatingError(null)
    try {
      await deleteGlobalRating(userId, tmdbId, mediaType, part)
    } catch (err) {
      setRatingError(err instanceof Error ? err.message : 'Could not remove your rating')
      return
    } finally {
      setSavingRating(false)
    }
    // Removed: the page changes now. The crowds' numbers follow on their own.
    setMyScores(null)
    setMyRubric(null)
    setConfirmRemove(false)
    setRating(false)
    setDiscussionRefresh((n) => n + 1)
    await refreshCommunity()
  }

  const BackButton = (
    <button
      type="button"
      onClick={onBack}
      className="grid h-11 w-11 place-items-center rounded-full border border-line/60 bg-bg/60 text-text backdrop-blur-md transition-colors hover:text-teal"
      aria-label="Back"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="m15 5-7 7 7 7" />
      </svg>
    </button>
  )

  if (detail === undefined) {
    return (
      <div className="px-5 pt-safe">
        <div className="mb-6">{BackButton}</div>
        <LoadingCards label="Finding the details…" />
      </div>
    )
  }

  if (notFound || !detail) {
    return (
      <div className="px-5 pt-safe">
        <div className="mb-6">{BackButton}</div>
        {error ? (
          // A failed load, not "no such title": say so and offer the retry.
          <div className="mp-rise py-10 text-center">
            <p role="alert" className="text-[13px] leading-snug text-coral">
              {error}
            </p>
            <button
              type="button"
              onClick={() => setReloadKey((n) => n + 1)}
              className="mt-3 min-h-11 rounded-full border border-line px-5 text-[12px] font-semibold text-muted transition-colors hover:text-text active:bg-surface-2"
            >
              Try again
            </button>
          </div>
        ) : (
          <p className="mp-rise py-10 text-center text-[13px] text-coral">
            TMDB has no record of this title.
          </p>
        )}
      </div>
    )
  }

  // A season or episode page shows ITS details over its show's backdrop, and
  // falls back to the show's where TMDB has nothing for the part.
  const heading = !part
    ? detail.name
    : part.episode === null
      ? (season?.name ?? partLabel(part))
      : (episode?.name ?? partLabel(part))
  const posterPath = part ? (season?.posterPath ?? detail.posterPath) : detail.posterPath
  const year = part ? (episode?.year ?? season?.year ?? null) : detail.year
  const overview = !part
    ? detail.overview
    : ((part.episode === null ? season?.overview : episode?.overview) ?? '')
  const tmdbRating = part ? (episode?.tmdbRating ?? null) : detail.tmdbRating
  const runtime = formatRuntime(part ? (episode?.runtimeMinutes ?? null) : detail.runtimeMinutes)
  const seasons =
    !part && detail.seasons ? `${detail.seasons} season${detail.seasons === 1 ? '' : 's'}` : null
  const episodeCount =
    part && part.episode === null && season
      ? `${season.episodes.length} episode${season.episodes.length === 1 ? '' : 's'}`
      : null
  const meta = [
    detail.mediaType === 'movie' ? 'Film' : 'TV',
    // a season's heading already names it; an episode's is its title
    part && part.episode !== null ? partLabel(part) : null,
    year ? String(year) : null,
    runtime,
    seasons,
    episodeCount,
  ].filter(Boolean)

  // An episode page steps to its neighbours in the season.
  const episodeIndex =
    episode && season ? season.episodes.findIndex((e) => e.episodeNumber === episode.episodeNumber) : -1
  const prevEpisode = season && episodeIndex > 0 ? season.episodes[episodeIndex - 1] : null
  const nextEpisode =
    season && episodeIndex >= 0 && episodeIndex < season.episodes.length - 1
      ? season.episodes[episodeIndex + 1]
      : null

  return (
    <div className="pb-4">
      {/* ---- backdrop hero ---- */}
      <div className="relative h-[200px] w-full overflow-hidden">
        {detail.backdropPath ? (
          <img
            src={backdropUrl(detail.backdropPath)}
            alt=""
            className="h-full w-full object-cover"
          />
        ) : (
          <div
            className="h-full w-full"
            style={{ backgroundImage: 'linear-gradient(160deg, #51C5BE, #3E7CB8)' }}
          />
        )}
        <div
          className="absolute inset-0"
          style={{ background: 'linear-gradient(180deg, rgba(21,18,27,0.15), var(--color-bg))' }}
        />
        <div
          className="absolute left-4"
          style={{ top: 'calc(env(safe-area-inset-top) + 1rem)' }}
        >
          {BackButton}
        </div>
      </div>

      {/* ---- poster + title, pulled up over the hero fade ---- */}
      <div className="-mt-16 px-5">
        <div className="flex items-end gap-4">
          <div className="relative h-[132px] w-[88px] shrink-0 overflow-hidden rounded-xl border border-line/60 bg-surface-2 shadow-[0_18px_40px_-18px_rgba(0,0,0,0.9)]">
            {posterPath ? (
              <img src={posterUrl(posterPath, 'w342')} alt="" className="h-full w-full object-cover" />
            ) : (
              <span
                aria-hidden
                className="grid h-full w-full place-items-center font-display text-3xl font-semibold text-bg"
                style={{ backgroundImage: 'linear-gradient(160deg, #51C5BE, #3E7CB8)' }}
              >
                {detail.name.charAt(0)}
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1 pb-1">
            {tmdbRating !== null && tmdbRating > 0 && (
              <div className="mb-1.5 flex items-center gap-1.5">
                {/* TMDB's number is nobody's here: muted, never the gold of your own scores */}
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" className="text-muted" aria-hidden>
                  <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 17.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.9L12 3.5Z" />
                </svg>
                <span className="font-mono text-[12px] font-bold text-muted">
                  {tmdbRating.toFixed(1)}
                </span>
                <span className="font-mono text-[10px] text-muted">TMDB</span>
              </div>
            )}
            {/* a part names its show, which is one tap away */}
            {part && (
              <button
                type="button"
                onClick={() => onOpenPart?.(null)}
                className="mb-1 block max-w-full truncate text-left font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-teal"
              >
                {detail.name}
              </button>
            )}
            <h1 className="font-display text-[26px] font-semibold leading-[1.05]">{heading}</h1>
          </div>
        </div>

        <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
          {meta.join(', ')}
        </p>
        {detail.genres.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {detail.genres.map((g) => (
              <span
                key={g}
                className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[11px] text-muted"
              >
                {g}
              </span>
            ))}
          </div>
        )}

        {error && <p role="alert" className="mt-4 text-[13px] leading-snug text-coral">{error}</p>}

        {/* ---- signed out: one honest invitation, no dead controls ---- */}
        {userId === null && (
          <div className="mt-4">
            <CtaButton onClick={onSignIn} className="w-full py-3.5 text-[14px]">
              Sign in to rate it
            </CtaButton>
            <p className="mt-2.5 text-center text-[13px] leading-snug text-muted">
              Rating, saving, and scoring a title with your group need an account. Browsing
              does not.
            </p>
          </div>
        )}

        {/* ---- actions first: the primary action never hides below the fold ---- */}
        {userId !== null && (
        <div className="mt-4 flex flex-col gap-3">
          {/* With a group, inviting it is the primary action. With none the
              invite is not shown disabled: rating it solo takes the gold. */}
          {groups.length > 0 && (
            <CtaButton
              onClick={() => setInviteOpen(true)}
              className="w-full py-3.5 text-[14px]"
            >
              Invite a group to rate it
            </CtaButton>
          )}
          {inviteOpen && (
            <GroupInviteSheet
              groups={groups}
              userId={userId}
              title={titleInput(detail)}
              genreIds={detail.genreIds}
              onStarted={(groupId) => {
                setInviteOpen(false)
                onStartedSession(groupId)
              }}
              onOpenRound={(groupId) => {
                setInviteOpen(false)
                onStartedSession(groupId)
              }}
              onClose={() => setInviteOpen(false)}
            />
          )}

          {/* consolidated secondary actions: solo rate + save, one cluster */}
          <div className="flex items-stretch gap-3">
            {groups.length === 0 && !myScores ? (
              <CtaButton
                onClick={rateFromActions}
                className="flex flex-1 items-center justify-center gap-2 py-3 text-[13px]"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 17.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.9L12 3.5Z" />
                </svg>
                Rate it solo
              </CtaButton>
            ) : (
            <button
              type="button"
              onClick={rateFromActions}
              className={`flex flex-1 items-center justify-center gap-2 rounded-full border py-3 text-[13px] font-semibold transition-colors ${
                myScores
                  ? 'border-gold/40 bg-gold/10 text-gold'
                  : 'border-line text-muted hover:border-teal/50 hover:text-text'
              }`}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill={myScores ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 17.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.9L12 3.5Z" />
              </svg>
              {myScores
                ? `Solo ${formatScore(memberWeightedScore(myScores, myWeights))}, edit`
                : 'Rate it solo'}
            </button>
            )}
            {/* lists, playlists and chat cards hold films and shows, not their parts */}
            {!part && (
            <button
              type="button"
              onClick={() => void toggleSave()}
              disabled={saving}
              aria-pressed={savedTitleId !== null}
              aria-busy={saving}
              className={`flex flex-1 items-center justify-center gap-2 rounded-full border py-3 text-[13px] font-semibold transition-colors disabled:opacity-60 ${celebrateSave ? 'mp-save-confirm' : ''} ${
                savedTitleId
                  ? 'border-teal/40 bg-teal/10 text-teal'
                  : 'border-line text-muted hover:border-teal/50 hover:text-text'
              }`}
            >
              <svg className={celebrateSave ? 'mp-score-feedback' : ''} width="15" height="15" viewBox="0 0 24 24" fill={savedTitleId ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M19 21 12 16.5 5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2Z" />
              </svg>
              {saving ? 'Saving…' : savedTitleId ? 'Saved' : 'Save'}
            </button>
            )}
          </div>

          {!part && (
          <>
          {/* ---- one row of two: add to a playlist, send it to someone ---- */}
          <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={toggleListsOpen}
            aria-expanded={listsOpen}
            className={`flex min-h-11 items-center justify-center gap-1.5 rounded-full border px-2 py-1 text-[13px] font-semibold leading-tight transition-colors ${
              containing.size > 0
                ? 'border-teal/40 bg-teal/10 text-teal'
                : 'border-line text-muted hover:border-teal/50 hover:text-text active:bg-surface-2'
            }`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="M3 9h18M8 5v14" />
            </svg>
            {containing.size > 0
              ? `In ${containing.size} playlist${containing.size === 1 ? '' : 's'}`
              : 'Add to a playlist'}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 transition-transform ${listsOpen ? 'rotate-180' : ''}`} aria-hidden>
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-line px-2 py-1 text-[13px] font-semibold leading-tight text-muted transition-colors hover:border-teal/50 hover:text-text active:bg-surface-2"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="3" y="5" width="18" height="14" rx="2.5" />
              <path d="m3.5 7 8.5 6 8.5-6" />
            </svg>
            Send to a chat
          </button>
          </div>
          {/* the playlist panel opens right under the row that holds its button */}
          {listsOpen && (
            <div className="mp-card rounded-2xl p-3">
              {myLists === null ? (
                listError ? (
                  <div className="flex items-center justify-between gap-3 px-1">
                    <p role="alert" className="text-[13px] leading-snug text-coral">
                      {listError}
                    </p>
                    <button
                      type="button"
                      onClick={loadLists}
                      className="min-h-11 shrink-0 rounded-full border border-line px-4 text-[12px] font-semibold text-muted transition-colors hover:text-text active:bg-surface-2"
                    >
                      Try again
                    </button>
                  </div>
                ) : (
                  <p className="px-1 py-1 text-[12px] text-muted">Loading…</p>
                )
              ) : (
                <>
                  {myLists.map((p) => {
                    const held = containing.has(p.id)
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={listBusyId !== null}
                        onClick={() => void handleToggleList(p.id)}
                        className="group flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors active:bg-surface-2 disabled:opacity-60"
                      >
                        <span
                          className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-colors ${
                            held ? 'border-teal bg-teal text-bg' : 'border-line text-transparent'
                          }`}
                        >
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <path d="m4.5 12.5 5 5 10-11" />
                          </svg>
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium transition-colors group-hover:text-teal">
                          {p.name}
                          <span className="tabular ml-2 font-mono text-[10px] font-normal text-muted">
                            {p.itemCount}
                          </span>
                        </span>
                        {p.groupId && (
                          <GroupMark
                            groupId={p.groupId}
                            name={groups.find((g) => g.id === p.groupId)?.name ?? 'G'}
                            size={18}
                          />
                        )}
                        {listBusyId === p.id && (
                          <span className="font-mono text-[9px] uppercase text-muted">…</span>
                        )}
                      </button>
                    )
                  })}
                  {/* new list destination: yours, or a group watchlist */}
                  {groups.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line/50 pt-2.5">
                      <span className="mr-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                        Add to
                      </span>
                      <button
                        type="button"
                        onClick={() => setNewListGroupId(null)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          newListGroupId === null
                            ? 'border-teal/50 bg-teal/10 text-teal'
                            : 'border-line text-muted hover:text-text'
                        }`}
                      >
                        Personal
                      </button>
                      {groups.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => setNewListGroupId(g.id)}
                          className={`flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-[11px] font-semibold transition-colors ${
                            newListGroupId === g.id
                              ? 'border-teal/50 bg-teal/10 text-teal'
                              : 'border-line text-muted hover:text-text'
                          }`}
                        >
                          <GroupMark groupId={g.id} name={g.name} size={16} />
                          {g.name}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <input
                      type="text"
                      maxLength={80}
                      placeholder={
                        newListGroupId === null ? 'New playlist…' : 'New group watchlist…'
                      }
                      value={newListName}
                      onChange={(e) => setNewListName(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && void handleCreateListWithTitle()}
                      className={`${fieldClassSm} flex-1`}
                    />
                    <button
                      type="button"
                      disabled={listBusyId !== null || newListName.trim().length === 0}
                      onClick={() => void handleCreateListWithTitle()}
                      className="shrink-0 rounded-full border border-teal/40 bg-teal/10 px-3.5 py-2 text-[12px] font-semibold text-teal disabled:opacity-50"
                    >
                      {listBusyId === 'new' ? 'Adding…' : 'Create'}
                    </button>
                  </div>
                  {listError && (
                    <p role="alert" className="mt-2 px-1 text-[13px] leading-snug text-coral">
                      {listError}
                    </p>
                  )}
                  {/* a group watchlist is never public: the line is the personal list's alone */}
                  {newListGroupId === null && (
                    <p className="mt-2 px-1 text-[13px] leading-snug text-muted">
                      New playlists are public on your profile. You can change that on the playlist.
                    </p>
                  )}
                </>
              )}
            </div>
          )}
          {shareOpen && detail && (
            <ShareToChatSheet
              label={`${detail.name}${detail.year ? ` (${detail.year})` : ''}`}
              // Resolved on send, so browsing the sheet never writes a row.
              resolveShare={async () => ({
                shareTitleId: await ensureTitleRow(titleInput(detail)),
              })}
              onClose={() => setShareOpen(false)}
              onSent={() => setShareOpen(false)}
            />
          )}
          </>
          )}
          {groups.length === 0 && (
            <p className="text-center text-[13px] leading-snug text-muted">
              Group rounds need a group first. Create one on the Rate tab.
            </p>
          )}
        </div>
        )}

        {overview && <p className="mt-5 text-[13px] leading-relaxed text-text/90">{overview}</p>}

        {/* ---- an episode steps to its neighbours ---- */}
        {part && part.episode !== null && onOpenPart && (prevEpisode || nextEpisode) && (
          <div className="mt-5 flex items-center justify-between gap-3">
            {prevEpisode ? (
              <button
                type="button"
                onClick={() => onOpenPart({ season: part.season, episode: prevEpisode.episodeNumber })}
                className="min-h-11 min-w-0 truncate rounded-full border border-line px-4 text-[12px] font-semibold text-muted transition-colors hover:border-teal/50 hover:text-text"
              >
                ← Episode {prevEpisode.episodeNumber}
              </button>
            ) : (
              <span />
            )}
            {nextEpisode && (
              <button
                type="button"
                onClick={() => onOpenPart({ season: part.season, episode: nextEpisode.episodeNumber })}
                className="min-h-11 min-w-0 truncate rounded-full border border-teal/40 bg-teal/10 px-4 text-[12px] font-semibold text-teal transition-colors hover:bg-teal/20"
              >
                Episode {nextEpisode.episodeNumber} →
              </button>
            )}
          </div>
        )}

        {/* ---- a show's seasons, each rated as a title of its own ---- */}
        {!part && onOpenPart && detail.seasonList && detail.seasonList.length > 0 && (
          <section className="mt-7">
            <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
              Seasons
            </p>
            <div className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {detail.seasonList.map((s) => (
                <button
                  key={s.seasonNumber}
                  type="button"
                  onClick={() => onOpenPart({ season: s.seasonNumber, episode: null })}
                  className="group w-[88px] shrink-0 text-left"
                >
                  <div className="h-[132px] w-[88px] overflow-hidden rounded-xl border border-line/60 bg-surface-2">
                    {s.posterPath ? (
                      <img
                        src={posterUrl(s.posterPath, 'w185')}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="grid h-full w-full place-items-center font-display text-2xl font-semibold text-muted">
                        {s.seasonNumber === 0 ? 'SP' : s.seasonNumber}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 truncate text-[12px] font-semibold transition-colors group-hover:text-teal">
                    {s.name}
                  </p>
                  <p className="truncate font-mono text-[10px] text-muted">
                    {s.episodeCount} episode{s.episodeCount === 1 ? '' : 's'}
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* ---- a season's episodes ---- */}
        {part && part.episode === null && onOpenPart && season && season.episodes.length > 0 && (
          <section className="mt-7">
            <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
              Episodes
            </p>
            <div className="mp-card divide-y divide-line/50 overflow-hidden rounded-[22px]">
              {season.episodes.map((e) => (
                <button
                  key={e.episodeNumber}
                  type="button"
                  onClick={() => onOpenPart({ season: part.season, episode: e.episodeNumber })}
                  className="group flex w-full items-center gap-3 px-4 py-3 text-left"
                >
                  <div className="h-[45px] w-[80px] shrink-0 overflow-hidden rounded-lg bg-surface-2">
                    {e.stillPath && (
                      <img
                        src={stillUrl(e.stillPath, 'w185')}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold transition-colors group-hover:text-teal">
                      {e.episodeNumber}. {e.name}
                    </p>
                    <p className="font-mono text-[10px] text-muted">
                      {[formatAirDate(e.airDate), formatRuntime(e.runtimeMinutes)]
                        .filter(Boolean)
                        .join(', ') || 'Date unavailable'}
                    </p>
                  </div>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-muted" aria-hidden>
                    <path d="m9 5 7 7-7 7" />
                  </svg>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* ---- where to watch (JustWatch data via TMDB) ---- */}
        {watch && (watch.stream.length > 0 || watch.rent.length > 0 || watch.buy.length > 0) && (
          <section className="mt-7">
            <div className="mb-2.5 flex items-baseline justify-between px-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
                Where to watch
              </p>
              {watch.link && (
                <a
                  href={watch.link}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-[10px] uppercase tracking-[0.14em] text-teal"
                >
                  All options
                </a>
              )}
            </div>
            <WhereToWatch providers={watch} />
          </section>
        )}

        {/* ---- community rating (both crowds, each on their own rubric) ---- */}
        {userId !== null && (
        <section ref={communityRef} className="mt-7 scroll-mt-4">
          <div className="mb-2.5 px-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
              Community rating
            </p>
            {showCrowds && (
              <p className="mt-1 text-[13px] leading-snug text-muted">
                Normies and Cinephiles score on different rubrics.
              </p>
            )}
          </div>
          <div className="mp-card rounded-[22px] p-5">
            {/* the crowds' side: once anyone has rated, and never above your own open sliders */}
            {showCrowds && (
            <>
            <div className="grid grid-cols-2 gap-4">
              {(['casual', 'buff'] as const).map((m, i) => {
                const crowd = modeScores?.[m]
                return (
                  <div key={m} className={i > 0 ? 'border-l border-line/50 pl-4' : ''}>
                    <p className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-teal">
                      {TASTE_MODES[m].plural}
                      {myMode === m && (
                        <span className="rounded-full bg-gold/15 px-1.5 py-0.5 font-mono text-[8px] font-bold uppercase tracking-[0.12em] text-gold">
                          you
                        </span>
                      )}
                    </p>
                    <span className="tabular mt-1 block font-display text-[34px] font-semibold leading-none text-teal">
                      {formatScore(crowd?.mashed ?? null)}
                    </span>
                    <p className="mt-1 font-mono text-[10px] text-muted">
                      {crowd && crowd.count > 0
                        ? `${crowd.count} ${crowd.count === 1 ? 'rating' : 'ratings'}`
                        : 'No ratings yet'}
                    </p>
                  </div>
                )
              })}
            </div>

            <div className="mt-4 flex items-center gap-1.5">
              {(['all', 'casual', 'buff'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => void loadHistogram(f)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    (histPending ?? histFilter) === f
                      ? 'border-teal/50 bg-teal/10 text-teal'
                      : 'border-line text-muted hover:text-text'
                  }`}
                >
                  {f === 'all' ? 'Everyone' : TASTE_MODES[f].plural}
                </button>
              ))}
            </div>

            <CommunityHistogram bins={communityBins} mashed={histogramMashed} crowd={histFilter} />
            </>
            )}

            {!rating && (
              <div className={`flex items-center justify-between gap-3 ${showCrowds ? 'mt-4 border-t border-line/60 pt-4' : ''}`}>
                {myScores ? (
                  <p className="text-[13px] text-muted">
                    You rated it{' '}
                    <span className="font-semibold text-gold">
                      {formatScore(memberWeightedScore(myScores, myWeights))}
                    </span>
                  </p>
                ) : (
                  <p className="text-[13px] leading-snug text-muted">
                    {showCrowds
                      ? 'Rate it yourself. It counts toward the community score.'
                      : modeScores !== null
                        ? 'No ratings yet. Be the first.'
                        : 'Rate it yourself.'}
                  </p>
                )}
                <div className="flex shrink-0 items-center gap-2">
                  {myScores && (
                    <button
                      type="button"
                      onClick={() => {
                        setRatingError(null)
                        setConfirmRemove(true)
                      }}
                      className="min-h-11 rounded-full border border-line px-3 text-[12px] font-semibold text-muted transition-colors hover:border-coral/50 hover:text-coral"
                    >
                      Remove
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={rateFromActions}
                    className="min-h-11 rounded-full border border-teal/40 bg-teal/10 px-4 text-[12px] font-semibold text-teal transition-colors hover:bg-teal/20"
                  >
                    {myScores ? 'Edit rating' : 'Rate it solo'}
                  </button>
                </div>
              </div>
            )}

            {confirmRemove && myScores && !rating && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-coral/30 bg-coral/5 px-4 py-3">
                <p className="min-w-0 flex-1 text-[13px] leading-snug text-muted">
                  Remove your rating? It drops out of the community score.
                </p>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmRemove(false)}
                    className="rounded-full px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wide text-muted hover:text-text"
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRemoveRating()}
                    disabled={savingRating}
                    className="rounded-full bg-coral/90 px-3.5 py-1.5 text-[12px] font-bold text-bg transition-transform active:scale-[0.98] disabled:opacity-60"
                  >
                    {savingRating ? 'Removing…' : 'Remove'}
                  </button>
                </div>
                {/* a failed remove says so here, on its own line under the row */}
                {ratingError && (
                  <p role="alert" className="w-full text-[13px] leading-snug text-coral">
                    {ratingError}
                  </p>
                )}
              </div>
            )}

            {/* the editor is the whole card while it is open, so no divider above it */}
            {rating && (
              <div>
                {askGenre && soloGenre && (
                  <div className="mb-3">
                    <GenrePrompt
                      genre={soloGenre}
                      where="solo"
                      busy={genreBusy}
                      onKeepStandard={() => void keepStandard(soloGenre)}
                      onMakeOwn={() => setGenreSheet(true)}
                    />
                    {genreError && (
                      <p role="alert" className="mt-2 text-[13px] leading-snug text-coral">
                        {genreError}
                      </p>
                    )}
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                    {soloGenre ? `Your ${genreDef(soloGenre).label} rubric` : 'Your rubric'}
                  </p>
                  {/* not while your rubrics are unknown (the read failed): the
                      sheet would start from the standard and overwrite yours */}
                  {soloGenre && mode === 'buff' && !askGenre && myGenreRubrics !== null && (
                    <button
                      type="button"
                      onClick={() => setGenreSheet(true)}
                      className="min-h-9 shrink-0 rounded-full px-1 text-[12px] font-semibold text-teal"
                    >
                      Edit my {genreDef(soloGenre).label} rubric
                    </button>
                  )}
                </div>
                <p className="pt-1 text-[13px] leading-snug text-muted">
                  Score each part for what it's trying to be.
                </p>
                {soloRubric.map((entry, i) => (
                  <ScoreSliderRow
                    key={entry.key}
                    className={`py-3 ${i > 0 ? 'border-t border-line/40' : ''}`}
                    label={entry.label}
                    // weights are a Cinephile's vocabulary; Normies get just the sliders
                    sub={
                      mode === 'buff' ? (
                        <p className="mt-0.5 font-mono text-[10px] text-muted">
                          weight {Math.round((entry.weight / soloWeightTotal) * 100)}%
                        </p>
                      ) : undefined
                    }
                    value={soloScores[entry.key] ?? 5}
                    onChange={(v) => {
                      setTouched(true)
                      setSoloScores((prev) => ({ ...prev, [entry.key]: v }))
                    }}
                  />
                ))}
                {/* wraps: the longer first-rating label drops the buttons to their own line */}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-3">
                  {/* a failed save says so right above the button that failed */}
                  {ratingError && (
                    <p role="alert" className="w-full text-[13px] leading-snug text-coral">
                      {ratingError}
                    </p>
                  )}
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                    Your score{' '}
                    <span className="tabular text-gold">
                      {formatScore(memberWeightedScore(soloScores, soloWeights))}
                    </span>
                  </span>
                  <div className="ml-auto flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRating(false)}
                      className="min-h-11 rounded-full px-3 font-mono text-[10px] uppercase tracking-wide text-muted hover:text-text"
                    >
                      Cancel
                    </button>
                    <CtaButton
                      tone="teal"
                      onClick={() => void handleSaveRating()}
                      disabled={savingRating || !canSaveRating}
                      className="px-4 py-2 text-[12px]"
                    >
                      {savingRating ? 'Saving…' : canSaveRating ? 'Save rating' : 'Move a slider to rate'}
                    </CtaButton>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
        )}

        {genreSheet && soloGenre && userId !== null && myGenreRubrics !== null && (
          <GenreRubricSheet
            userId={userId}
            genre={soloGenre}
            initial={myGenreRubrics.get(soloGenre) ?? null}
            onSaved={(rows) => {
              applyGenreChoice(soloGenre, rows)
              setGenreSheet(false)
            }}
            onClose={() => setGenreSheet(false)}
          />
        )}

        {/* ---- cast (the show's, so not repeated on its seasons and episodes) ---- */}
        {!part && detail.cast.length > 0 && (
          <section className="mt-7">
            <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
              Cast
            </p>
            <div className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {detail.cast.map((c, i) => (
                <div key={`${c.name}-${i}`} className="w-16 shrink-0 text-center">
                  <div className="h-16 w-16 overflow-hidden rounded-full border border-line/60 bg-surface-2">
                    {c.profilePath ? (
                      <img src={posterUrl(c.profilePath, 'w185')} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <span className="grid h-full w-full place-items-center font-display text-lg text-muted">
                        {c.name.charAt(0)}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 truncate text-[10px] font-medium leading-tight">{c.name}</p>
                  {c.character && (
                    <p className="truncate font-mono text-[9px] text-muted">{c.character}</p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ---- cross-group Mashed history: only once a group of yours has a verdict ---- */}
        {userId !== null && history.length > 0 && (
        <section className="mt-7">
          <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            Your groups’ verdicts
          </p>
            <div className="mp-card divide-y divide-line/50 overflow-hidden rounded-[22px]">
              {(() => {
                // Combined verdict: the mean of the LATEST Mashed per group you
                // can see (re-rated nights count once — history is newest-first,
                // so the first entry per group is its current verdict; sealed
                // rounds stay out until you score them). Only worth a row once
                // two or more groups have weighed in.
                const seen = new Set<string>()
                const visible = history
                  .filter((entry) => {
                    if (seen.has(entry.groupId)) return false
                    seen.add(entry.groupId)
                    return true
                  })
                  .map((entry) => mashedScore(entry.scorecards, weightsFromRubric(entry.rubric)))
                  .filter((m): m is number => m !== null)
                if (visible.length < 2) return null
                const combined = visible.reduce((sum, m) => sum + m, 0) / visible.length
                return (
                  <div className="flex items-center justify-between bg-teal/5 px-5 py-3.5">
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold">All your groups</p>
                      <p className="font-mono text-[10px] text-muted">
                        {visible.length} groups combined
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="tabular font-display text-[26px] font-semibold leading-none text-teal">
                        {formatScore(combined)}
                      </span>
                      <p className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-teal">
                        Combined
                      </p>
                    </div>
                  </div>
                )
              })()}
              {history.map((entry, i) => {
                const mashed = mashedScore(entry.scorecards, weightsFromRubric(entry.rubric))
                // A newer reveal from the same group above this one means the
                // group re-rated: this row is history, not the current verdict.
                const rerated = history
                  .slice(0, i)
                  .some((h) => h.groupId === entry.groupId)
                return (
                  <button
                    key={entry.sessionId}
                    type="button"
                    onClick={() => onOpenSession?.(entry.groupId, entry.sessionId)}
                    // A verdict is a night that happened: tapping it reopens
                    // THAT Reveal, the same door GroupLog rows open.
                    className="group flex w-full items-center justify-between px-5 py-3.5 text-left"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold transition-colors group-hover:text-teal">
                        {entry.groupName}
                      </p>
                      <p className="font-mono text-[10px] text-muted">
                        {formatRevealed(entry.revealedAt)}
                        {rerated ? ', an earlier round' : ''}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      {mashed === null ? (
                        // Sealed for you: lock, never a bare dash (DESIGN.md).
                        <>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="ml-auto text-muted" aria-hidden>
                            <rect x="4" y="10" width="16" height="11" rx="2.5" />
                            <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                          </svg>
                          <p className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-muted">
                            Sealed
                          </p>
                        </>
                      ) : (
                        <>
                          <span className="tabular font-display text-[26px] font-semibold leading-none text-teal">
                            {formatScore(mashed)}
                          </span>
                          <p className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-teal">
                            Mashed
                          </p>
                        </>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
        </section>
        )}

        {/* ---- discussion: group debriefs + everyone's takes ---- */}
        {userId !== null && (
          <DiscussionSection
            title={titleInput(detail)}
            groups={groups}
            userId={userId}
            initialGroupId={discussGroupId}
            composerSeed={discussSeed}
            refreshKey={discussionRefresh}
            roundGroupIds={history.map((h) => h.groupId)}
            onRate={rateFromActions}
            onOpenRound={(groupId) => {
              const night = history.find((h) => h.groupId === groupId)
              if (night && onOpenSession) onOpenSession(groupId, night.sessionId)
              else onStartedSession(groupId)
            }}
          />
        )}
      </div>
    </div>
  )
}
