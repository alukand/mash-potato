import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ensureTitleRow,
  fetchModeHistogram,
  fetchModeScores,
  fetchMyGenreRubrics,
  fetchMyGenreRule,
  fetchMyGlobalRating,
  fetchMyPlaylistsContaining,
  fetchMyTasteMode,
  fetchSavedTitleId,
  fetchSeasonDetail,
  fetchTitleDetail,
  fetchTitleHistory,
  fetchWatchProviders,
  saveTitle,
  unsaveTitle,
} from '../lib/api'
import type {
  GroupInfo,
  ModeScores,
  NewTitle,
  SeasonDetail,
  SessionRubricEntry,
  TitleDetail,
  TitleHistoryEntry,
  TitlePart,
  WatchProviders,
} from '../lib/api'
import { pickActiveGroup, readStoredGroupId } from '../lib/activeGroup'
import { communityWeights, genreForTitle } from '../lib/genres'
import type { GenreRule } from '../lib/genres'
import { useGround } from '../lib/ground'
import { weightsFromRubric } from '../lib/mapping'
import { timeLeft } from '../lib/nightWords'
import type { LiveRound } from '../lib/pulse'
import { refreshRewards } from '../lib/rewardsStore'
import { soloWeightsFor } from '../lib/rubricCatalog'
import type { TasteMode } from '../lib/rubricCatalog'
import { formatScore, memberWeightedScore } from '../lib/scoring'
import type { CategoryScores } from '../lib/scoring'
import { CastRow } from '../components/CastRow'
import { DiscussionSection } from '../components/DiscussionSection'
import { GroupInviteSheet } from '../components/GroupInviteSheet'
import { LongText } from '../components/LongText'
import { SaveLists } from '../components/SaveLists'
import { ShareToChatSheet } from '../components/ShareToChatSheet'
import { ShowParts } from '../components/ShowParts'
import { SoloCard } from '../components/SoloCard'
import type { GenreRubrics } from '../components/SoloCard'
import { TitleCrowd } from '../components/TitleCrowd'
import type { Crowd } from '../components/TitleCrowd'
import { TitleHero, TitleHeroLoading } from '../components/TitleHero'
import { TitleNights } from '../components/TitleNights'
import { TitleWatch } from '../components/TitleWatch'
import { Who } from '../components/Who'
import { fetchTitleRounds } from '../lib/titleRounds'
import { saidWhy } from '../lib/saidWhy'
import { factsFor, headingFor } from '../lib/titleWords'
import { Action, BackButton, CheckIcon, CtaButton, Problem } from '../components/ui'

// Solo ratings follow YOUR taste mode AND the title's genre (lib/genres.ts):
// Normies score the enjoyment-heavy three, Cinephiles the base-seven craft
// rubric, each plus what the genre's standard adds, or a Cinephile's own
// rubric for the genre. A rating keeps the card it was given with. What
// everyone gave it is read per crowd, each on its standard card for the
// title's genre.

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
  /** Open a night: a lit one from the list, or the round that is open now. */
  onOpenSession?: (groupId: string, sessionId: string) => void
  /** Deep link: open the discussion on this group's thread. */
  discussGroupId?: string | null
  /** Deep link: composer placeholder (the reveal's clash headline). */
  discussSeed?: string | null
  onBack: () => void
  /** The group's own page, for a talk whose night is not at hand. */
  onOpenGroup: (groupId: string) => void
  onOpenUser?: (userId: string) => void
  /** Scoring it alone takes the whole screen, so the tab bar steps aside. */
  onCardOpen?: (open: boolean) => void
}

// What a failed load says: a fixed line beside a "Try again", never a raw error.
const TITLE_LOAD_FAILED = 'Could not load this title. Check your connection and try again.'
const SEASON_LOAD_FAILED = 'Could not load this season. Check your connection and try again.'

/** The way into a round, in the words Home uses for it. */
function wayIn(round: LiveRound): { say: string; quiet: boolean } {
  if (round.iLocked) return round.allIn ? { say: 'Reveal the scores', quiet: false } : { say: 'Your card is sealed', quiet: true }
  return round.mine === 'passed' ? { say: 'You passed. Score it anyway', quiet: true } : { say: 'Score it blind', quiet: false }
}

/**
 * One film's own page (or a show's, a season's, an episode's): do we want this
 * one? The nights your groups had with it, the way to score it, then all there
 * is to know. It lives on the App view-stack with its own way back.
 */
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
  onOpenGroup,
  onOpenUser,
  onCardOpen,
}: TitleDetailScreenProps) {
  const [detail, setDetail] = useState<TitleDetail | null | undefined>(undefined)
  // A season page, or an episode page (its season carries the episodes).
  // Films and shows never load one. A part page never opens without it: a
  // missing season is a failed load (see the load effect).
  const [season, setSeason] = useState<SeasonDetail | null>(null)
  const [notFound, setNotFound] = useState(false)
  // The page's own line: a load that failed. Every other failure is said
  // beside the control that failed.
  const [error, setError] = useState<string | null>(null)
  // "Try again" on a failed load bumps this, and the load effect runs again.
  const [reloadKey, setReloadKey] = useState(0)

  const [history, setHistory] = useState<TitleHistoryEntry[]>([])
  /** Blind rounds open on this title right now, the one that needs me first. */
  const [rounds, setRounds] = useState<LiveRound[]>([])
  const [watch, setWatch] = useState<WatchProviders | null>(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)

  // ---- saving, and the lists it opens ----
  const [savedTitleId, setSavedTitleId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [celebrateSave, setCelebrateSave] = useState(false)
  const [saveFailed, setSaveFailed] = useState<string | null>(null)
  const [listsOpen, setListsOpen] = useState(false)
  /** The lists it is on: list id to the title's own id there. */
  const [holds, setHolds] = useState<Map<string, string>>(new Map())

  // ---- what everyone gave it ----
  const [modeScores, setModeScores] = useState<ModeScores | null>(null)
  const [communityBins, setCommunityBins] = useState<number[]>([])
  // The crowd whose bars are on screen, and the chip just tapped whose bars
  // are still loading. The chip moves first; the bars and the number follow
  // what is actually drawn.
  const [crowd, setCrowd] = useState<Crowd>('all')
  const [crowdPending, setCrowdPending] = useState<Crowd | null>(null)
  // Only the latest histogram request may land.
  const histRequestRef = useRef(0)

  // ---- scoring it alone ----
  const [myMode, setMyMode] = useState<TasteMode | null>(null)
  const [myScores, setMyScores] = useState<CategoryScores | null>(null)
  // The card my rating was given with (null: a rating from before genre rubrics).
  const [myRubric, setMyRubric] = useState<SessionRubricEntry[] | null>(null)
  const [myGenreRule, setMyGenreRule] = useState<GenreRule>('first')
  // null until loaded, and null when the read failed: unknown is not "never
  // asked". The genre prompt and the rubric editor both wait for a real map,
  // so a saved rubric is never overwritten blind.
  const [myGenreRubrics, setMyGenreRubrics] = useState<GenreRubrics | null>(null)
  const [rating, setRating] = useState(false)
  const [justRated, setJustRated] = useState(false)
  // bumped when a rating changes (it gates the public discussion)
  const [discussionRefresh, setDiscussionRefresh] = useState(0)

  // The episode, when this page is one (its season carries them all).
  const episode =
    part && part.episode !== null
      ? (season?.episodes.find((e) => e.episodeNumber === part.episode) ?? null)
      : null
  // Effect dependency for the part: its numbers, not the object's identity.
  const partKey = part ? `${part.season}:${part.episode ?? ''}` : ''

  const posterPath = part ? (season?.posterPath ?? detail?.posterPath ?? null) : (detail?.posterPath ?? null)
  // undefined until the details are in: the page keeps the colour it came from
  useGround(detail ? posterPath : undefined, 'down')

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

  useEffect(() => {
    let cancelled = false
    setDetail(undefined)
    setNotFound(false)
    setError(null)
    setSaveFailed(null)
    setRating(false)
    setJustRated(false)
    setInviteOpen(false)
    setListsOpen(false)
    setRounds([])
    setCrowd('all')
    setCrowdPending(null)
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
    // Promise.all, so browsing loads ONLY the public TMDB surface.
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
      // Here rather than after, so the page never offers to start a round and
      // then swaps the button under your thumb for the one that is open.
      fetchTitleRounds(groups, userId, tmdbId, mediaType, part),
    ])
      .then(([d, savedId, hist, comm, mine, histogram, mode, on, providers, s, rule, genreRubrics, open]) => {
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
        setHolds(on)
        setWatch(providers)
        setRounds(open)
      })
      .catch(() => failLoad(TITLE_LOAD_FAILED))
    return () => {
      cancelled = true
    }
    // `part` is read through partKey: its numbers, not the object's identity.
    // `groups` are loaded before any title opens. reloadKey is "Try again":
    // the same title, loaded once more.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tmdbId, mediaType, userId, partKey, reloadKey])

  // Saving also opens your lists, because "save" and "put it on a list" are one
  // thought. Taking it back stays one tap.
  async function toggleSave() {
    if (!detail || userId === null) return
    const keep = savedTitleId === null
    setSaving(true)
    setCelebrateSave(false)
    setSaveFailed(null)
    setListsOpen(keep)
    try {
      if (savedTitleId) {
        await unsaveTitle(userId, savedTitleId)
        setSavedTitleId(null)
      } else {
        setSavedTitleId(await saveTitle(userId, titleInput(detail)))
        setCelebrateSave(true)
      }
    } catch (err) {
      setListsOpen(false)
      setSaveFailed(
        saidWhy(err, `${keep ? 'Could not save it.' : 'Could not unsave it.'} Check your connection and try again.`),
      )
    } finally {
      setSaving(false)
    }
  }

  // One loader for the bars. The latest request wins, so a slow answer for an
  // earlier chip never lands under a newer one. The chip moves at once
  // (pending); the bars and the number change together, and a load that fails
  // leaves the chip on the crowd still on screen.
  async function loadHistogram(next: Crowd) {
    if (userId === null) return
    histRequestRef.current += 1
    const request = histRequestRef.current
    setCrowdPending(next)
    try {
      const bins = await fetchModeHistogram(
        tmdbId,
        mediaType,
        next === 'all' ? null : next,
        part,
        communityWeights(detail?.genreIds ?? []),
      )
      if (request !== histRequestRef.current) return
      setCommunityBins(bins)
      setCrowd(next)
    } catch {
      // leave the previous bins; the chips stay usable
    }
    if (request === histRequestRef.current) setCrowdPending(null)
  }

  // The crowds' numbers after my rating changed. Best effort: the rating is
  // already saved (or gone), so a refresh that fails stays quiet instead of
  // reading as a failed write. The numbers catch up on the next visit.
  async function refreshCommunity() {
    if (userId === null) return
    await Promise.all([
      fetchModeScores(tmdbId, mediaType, part, communityWeights(detail?.genreIds ?? []))
        .then(setModeScores)
        .catch(() => {}),
      loadHistogram(crowd),
    ])
  }

  // Scoring alone is the whole page while it lasts: it opens at its top, and
  // closing it puts you back where you asked for it (the button, or the talk).
  const cameFrom = useRef<{ y: number; from: Element | null }>({ y: 0, from: null })
  const scrollNext = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (scrollNext.current === null) return
    window.scrollTo(0, scrollNext.current)
    scrollNext.current = null
    // the card takes the focus itself; closing it gives it back
    const { from } = cameFrom.current
    if (!rating && from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true })
  }, [rating])
  const cardOpen = useRef(onCardOpen)
  useEffect(() => {
    cardOpen.current = onCardOpen
  }, [onCardOpen])
  useLayoutEffect(() => {
    if (!rating) return
    cardOpen.current?.(true)
    return () => cardOpen.current?.(false)
  }, [rating])
  function openRating() {
    if (rating) return
    cameFrom.current = { y: window.scrollY, from: document.activeElement }
    scrollNext.current = 0
    setJustRated(false)
    setRating(true)
  }
  function closeRating() {
    scrollNext.current = cameFrom.current.y
    setRating(false)
  }

  // The page changes at once; the crowds' numbers follow on their own.
  function rated(scores: CategoryScores | null, card: SessionRubricEntry[] | null) {
    setMyScores(scores)
    setMyRubric(card)
    setJustRated(scores !== null)
    closeRating()
    // the rating gates public discussion; let the section re-check
    setDiscussionRefresh((n) => n + 1)
    // a first solo rating of a film can earn a token
    if (userId !== null && scores !== null) void refreshRewards(userId)
    void refreshCommunity()
  }

  if (detail === undefined) return <TitleHeroLoading onBack={onBack} />

  if (notFound || !detail) {
    return (
      <div className="px-5 pt-safe">
        <BackButton onClick={onBack} />
        {error ? (
          // A failed load, not "no such title": say so and offer the retry.
          <Problem className="bleed-x mt-4" onRetry={() => setReloadKey((n) => n + 1)}>
            {error}
          </Problem>
        ) : (
          <h1 className="t-h1 mt-4">TMDB has no record of this title.</h1>
        )}
      </div>
    )
  }

  const heading = headingFor(detail, part, episode)
  const picturePath = episode?.stillPath ?? detail.backdropPath
  const overview = !part
    ? detail.overview
    : ((part.episode === null ? season?.overview : episode?.overview) ?? '')

  // My number reads on the card I rated with; older ratings, on my mode's card.
  const mode = myMode ?? 'buff'
  const myNumber = myScores
    ? memberWeightedScore(myScores, myRubric ? weightsFromRubric(myRubric) : soloWeightsFor(mode))
    : null

  const openSession = (groupId: string, sessionId: string) => onOpenSession?.(groupId, sessionId)
  const round = rounds.at(0) ?? null
  // The groups with no round open on it: they can still be asked to start one.
  const askable = groups.filter((g) => !rounds.some((r) => r.group.id === g.id))
  // The button names a group, so nobody is ever invited by surprise; the sheet
  // it opens has the others.
  const named = pickActiveGroup(askable, readStoredGroupId())
  const again = named !== null && history.some((h) => h.groupId === named.id)

  const nights = userId !== null && history.length > 0 && (
    <TitleNights history={history} posterPath={posterPath} onOpen={openSession} />
  )
  const scoreAlone = (
    <button type="button" data-tone="quiet" onClick={openRating} className="mp-btn">
      <span className="min-w-0">{myNumber === null ? 'Score it alone' : 'Change my score'}</span>
      {myNumber !== null && (
        <span className={`t-num shrink-0 ${justRated ? 'mp-save-confirm' : ''}`} style={{ fontSize: 34 }}>
          {formatScore(myNumber)}
        </span>
      )}
    </button>
  )

  return (
    <>
      {/* Hidden while you score it alone, never unmounted: a half-written
          comment lives in there. */}
      <div className={rating ? 'invisible h-0 overflow-hidden' : 'pb-10'}>
        <TitleHero
          title={heading}
          facts={[
            factsFor(detail, part, season, episode),
            round && `${round.inviter} started it in ${round.group.name}.`,
          ]
            .filter(Boolean)
            .join(' ')}
          picturePath={picturePath}
          posterPath={posterPath}
          onBack={onBack}
          // chat cards hold films and shows, not their parts
          onSend={userId !== null && !part ? () => setShareOpen(true) : undefined}
        >
          {round && userId !== null && (
            <>
              <Who ids={round.lockedIds} members={round.members} userId={userId} locked className="mt-2" />
              <Who
                ids={round.outIds}
                members={round.members}
                userId={userId}
                locked={false}
                after={round.part.invitedIds.length > 0 ? `Answers close in ${timeLeft(round.part.windowRemainingMs)}.` : ''}
                className="mt-2"
              />
            </>
          )}
        </TitleHero>

        <div className="px-5">
          {!round && nights}

          {userId === null ? (
            // one honest invitation, no dead controls
            <>
              <CtaButton bleed arrow onClick={onSignIn}>
                Sign in to score it
              </CtaButton>
              <p className="t-body mt-3 text-muted">
                Scoring and saving need an account. Looking around does not.
              </p>
            </>
          ) : (
            <>
              {round ? (
                <>
                  <CtaButton
                    bleed
                    arrow
                    tone={wayIn(round).quiet ? 'quiet' : 'main'}
                    onClick={() => openSession(round.group.id, round.session.id)}
                  >
                    {wayIn(round).say}
                  </CtaButton>
                  {rounds.slice(1).map((r) => (
                    <CtaButton
                      key={r.session.id}
                      bleed
                      arrow
                      tone="quiet"
                      className="mt-0.5"
                      onClick={() => openSession(r.group.id, r.session.id)}
                    >
                      Also open in {r.group.name}
                    </CtaButton>
                  ))}
                </>
              ) : named ? (
                <CtaButton bleed arrow onClick={() => setInviteOpen(true)} className={nights ? 'mt-5' : ''}>
                  Score it {again ? 'again ' : ''}with {named.name}
                </CtaButton>
              ) : (
                // With no group there is nobody to invite: scoring it alone is
                // the main thing here, until you have.
                myNumber === null && (
                  <CtaButton bleed arrow onClick={openRating}>
                    Score it alone
                  </CtaButton>
                )
              )}

              {/* lists, saves and chat cards hold films and shows, not their parts */}
              {(!part || groups.length > 0 || myNumber !== null) && (
                <div className="bleed-x mt-0.5 flex gap-0.5">
                  {(groups.length > 0 || myNumber !== null) && scoreAlone}
                  {!part && (
                    <button
                      type="button"
                      data-tone="quiet"
                      disabled={saving}
                      aria-pressed={savedTitleId !== null}
                      aria-busy={saving}
                      onClick={() => void toggleSave()}
                      className={`mp-btn ${celebrateSave ? 'mp-save-confirm' : ''}`}
                    >
                      <span>{savedTitleId !== null ? 'Saved' : saving ? 'Saving…' : 'Save'}</span>
                      {savedTitleId !== null && <CheckIcon size={24} />}
                    </button>
                  )}
                </div>
              )}
              {saveFailed && <Problem className="bleed-x mt-0.5">{saveFailed}</Problem>}
              {!part && (
                <SaveLists
                  key={`${mediaType}:${tmdbId}`}
                  userId={userId}
                  groups={groups}
                  tmdbId={tmdbId}
                  mediaType={mediaType}
                  title={titleInput(detail)}
                  open={listsOpen}
                  onToggle={() => setListsOpen((v) => !v)}
                  saved={savedTitleId !== null}
                  holds={holds}
                  onHolds={setHolds}
                />
              )}
              {round && named && (
                <Action onClick={() => setInviteOpen(true)}>
                  Score it with {askable.length === 1 ? named.name : 'another group'}
                </Action>
              )}
              {groups.length === 0 && (
                <p className="t-body mt-3 text-muted">
                  To score it with other people, start a group on the Groups tab.
                </p>
              )}
              {justRated && (
                <p role="status" className="sr-only">
                  Your score is saved.
                </p>
              )}
            </>
          )}

          {round && nights && <div className="mt-5">{nights}</div>}

          {overview && (
            <div className="mt-7">
              <LongText>{overview}</LongText>
            </div>
          )}

          {mediaType === 'tv' && onOpenPart && (
            <div className="mt-10">
              <ShowParts show={detail.name} part={part} seasons={detail.seasonList ?? []} season={season} onOpen={onOpenPart} />
            </div>
          )}

          {watch && (
            <div className="mt-10">
              <TitleWatch watch={watch} />
            </div>
          )}

          {userId !== null && (
            <div className="mt-10">
              <TitleCrowd
                scores={modeScores}
                myMode={myMode}
                crowd={crowd}
                pending={crowdPending}
                bins={communityBins}
                onCrowd={(c) => void loadHistogram(c)}
                onRetry={() => void refreshCommunity()}
              />
            </div>
          )}

          {/* the show's, so not repeated on its seasons and episodes */}
          {!part && (
            <div className="mt-10">
              <CastRow cast={detail.cast} />
            </div>
          )}

          {userId !== null && (
            <div className="mt-10">
              <DiscussionSection
                title={titleInput(detail)}
                groups={groups}
                userId={userId}
                initialGroupId={discussGroupId}
                composerSeed={discussSeed}
                refreshKey={discussionRefresh}
                roundGroupIds={history.map((h) => h.groupId)}
                onRate={openRating}
                onOpenUser={onOpenUser}
                onOpenRound={(groupId) => {
                  const night = history.find((h) => h.groupId === groupId)
                  if (night && onOpenSession) onOpenSession(groupId, night.sessionId)
                  else onOpenGroup(groupId)
                }}
              />
            </div>
          )}
        </div>
      </div>

      {rating && userId !== null && (
        <SoloCard
          userId={userId}
          heading={heading}
          title={titleInput(detail)}
          tmdbId={tmdbId}
          mediaType={mediaType}
          part={part}
          picturePath={picturePath}
          posterPath={posterPath}
          genreIds={detail.genreIds}
          mode={mode}
          genre={genreForTitle(detail.genreIds, myGenreRule)}
          genreRubrics={myGenreRubrics}
          onGenreRubrics={setMyGenreRubrics}
          mine={myScores && myNumber !== null ? { scores: myScores, number: myNumber } : null}
          onSaved={rated}
          onRemoved={() => rated(null, null)}
          onLeave={closeRating}
        />
      )}

      {inviteOpen && userId !== null && named && (
        <GroupInviteSheet
          groups={askable}
          startWith={named.id}
          userId={userId}
          title={titleInput(detail)}
          genreIds={detail.genreIds}
          onStarted={(groupId, sessionId) => {
            setInviteOpen(false)
            openSession(groupId, sessionId)
          }}
          onOpenRound={(groupId, sessionId) => {
            setInviteOpen(false)
            openSession(groupId, sessionId)
          }}
          onClose={() => setInviteOpen(false)}
        />
      )}

      {shareOpen && userId !== null && (
        <ShareToChatSheet
          userId={userId}
          label={`${detail.name}${detail.year ? ` (${detail.year})` : ''}`}
          // Resolved on send, so browsing the sheet never writes a row.
          resolveShare={async () => ({ shareTitleId: await ensureTitleRow(titleInput(detail)) })}
          onClose={() => setShareOpen(false)}
          onSent={() => setShareOpen(false)}
        />
      )}
    </>
  )
}
