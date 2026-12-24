import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { analyze, categoryStat, formatScore, memberWeightedScore } from '../lib/scoring'
import type { CategoryScores, MemberScorecard } from '../lib/scoring'
import { revealHeadline } from '../lib/revealHeadline'
import { useGround } from '../lib/ground'
import { useBackdrop } from '../hooks/useBackdrop'
import { weightsFromRubric } from '../lib/mapping'
import {
  backfillCategoryScore,
  createSession,
  fetchAllScorecards,
  fetchGenreRubricsOf,
  fetchGroupRubrics,
  fetchLatestSession,
  fetchMyBlocks,
  fetchMyGenreRubrics,
  fetchSessionById,
  fetchTitleDetail,
  lateScoreSession,
  onSessionChange,
} from '../lib/api'
import type { GroupInfo, GroupRubricRow, MemberInfo, SessionInfo } from '../lib/api'
import { colorForMember } from '../lib/palette'
import { touchRecentGroup } from '../lib/activeGroup'
import { catalogCategory, mashRubrics, splitRubricForMember } from '../lib/rubricCatalog'
import { genreForTitle, resolveGenreRound, roundRowsFor } from '../lib/genres'
import type { GenreKey } from '../lib/genres'
import type { MemberRubric } from '../lib/rubricCatalog'
import { Ask } from './Ask'
import { Avatar } from './avatars'
import { Action, Arrow, BackButton, CtaButton, ExtraCategoryChips, Problem, SectionTitle } from './ui'
import { BigNumber } from './BigNumber'
import { Still } from './Film'
import { Headline } from './Headline'
import { Mascot } from './Mascot'
import { LockBand, OneSentence, ScoringTop } from './ScoringParts'
import { WhoGaveWhat } from './WhoGaveWhat'
import { ScoreRow, ScoreRows } from './ScoreRows'
import { unscored, withScore } from '../lib/scoreCard'
import type { SessionRubricEntry } from '../lib/mapping'
import { RoundLines } from './RoundLines'
import { EmptyChair, EnvelopeNote } from './EmptyChair'
import { markKey } from '../lib/yardstick'
import { RoundScorer } from './RoundScorer'
import { ShareRevealSheet } from './ShareRevealSheet'
import { MashMath } from './MashMath'
import { LoadingCards } from './Moments'
import { RoundGames } from './RoundGames'
import { refreshRewards } from '../lib/rewardsStore'
import { clearScoreDraft, readScoreDraft, writeScoreDraft } from '../lib/scoreDraft'
import type { TitlePart } from '../lib/titleParts'
import type { OpenTitle } from '../lib/urlState'
import { saidWhy } from '../lib/saidWhy'

interface SessionPanelProps {
  group: GroupInfo
  members: MemberInfo[]
  userId: string
  /** View a SPECIFIC past session (from the log) instead of the latest. */
  viewSessionId?: string | null
  /** Rendered when the group has no rounds yet (the start-a-round block). */
  startRound: ReactNode
  /** "Start the next round" tapped on a revealed panel. */
  onStartNext: () => void
  /** "Rate it again" made a new blind round: show that one. */
  onRerated?: (sessionId: string) => void
  /** Open the title's discussion on this group's thread (the debrief). */
  onDiscuss?: (
    tmdbId: number,
    mediaType: 'movie' | 'tv',
    seed: string,
    part: TitlePart | null,
  ) => void
  /** Tap the reveal's poster/title to open the title page (or the episode's). */
  onOpenTitle?: OpenTitle
  /** A fight or a best-take vote just closed (the trophy shelf has news). */
  onGamesSettled?: () => void
  /** Bumped by the app when it comes back to the foreground or a push is
   *  tapped: realtime does not replay what it missed, so load again. */
  refreshTick?: number
  /** The round on screen changed (a new one started, or this one revealed):
   *  the log and the shelves under the panel are out of date. */
  onRoundChanged?: () => void
  /** A Reveal was refused as "not everyone is in": refetch the member list. */
  onRosterStale?: () => void
  onBack: () => void
}

// One night: the blind card while the round is open, and the moment the Reveal
// fires (realtime) the lights come up on the same page. The ground follows:
// lit only once this member may see the scores.

/** Category-aware debrief seeds: name the split, then ask why (every part of
 *  a movie is a choice someone made; the thread is where you defend your read
 *  of it). Keyed by category KEY with the display label interpolated, so the
 *  animated relabels (Animation, Voice Acting) read right for free. */
const DISCUSS_SEEDS: Record<string, (label: string) => string> = {
  story: (l) => `Split over ${l}. In one sentence, what was it actually about?`,
  writing: (l) => `Split over ${l}. Quote the line that sold it, or the one that lost you.`,
  acting: (l) => `Split over ${l}. Which performance did you buy, and which one broke?`,
  cinematography: (l) => `Split over ${l}. Every frame is a choice. Which image stuck with you?`,
  pacing: (l) => `Split over ${l}. Where did it drag for you, and where did it fly?`,
  scoreSound: (l) => `Split over ${l}. Beyond the songs, what did the sound do for you?`,
  emotionalImpact: (l) => `Split over ${l}. What did the last shot leave you with?`,
  humor: (l) => `Split over ${l}. Which joke landed hardest, and which one died?`,
  fearFactor: (l) => `Split over ${l}. What actually got under your skin?`,
  animation: (l) => `Split over ${l}. Every frame is a choice. Which image stuck with you?`,
}

const discussSeedFor = (key: string, label: string) =>
  (DISCUSS_SEEDS[key] ?? ((l: string) => `Split over ${l}. Defend your take…`))(label)

/**
 * The late card's starting scores: whatever `from` already holds for this
 * round's rubric, and nothing made up for the rest.
 */
function seedLateScores(
  split: { core: { key: string }[]; extras: { key: string }[] },
  from: CategoryScores | undefined,
): CategoryScores {
  const scores: CategoryScores = {}
  for (const e of [...split.core, ...split.extras]) {
    if (typeof from?.[e.key] === 'number') scores[e.key] = from[e.key]
  }
  return scores
}

export function SessionPanel({
  group,
  members,
  userId,
  viewSessionId = null,
  startRound,
  onStartNext,
  onRerated,
  onDiscuss,
  onOpenTitle,
  onGamesSettled,
  refreshTick,
  onRoundChanged,
  onRosterStale,
  onBack,
}: SessionPanelProps) {
  // Normie groups share one rubric, so nothing is an opt-in extra there.
  const isCasual = group.tasteMode === 'casual'
  const [session, setSession] = useState<SessionInfo | null | undefined>(undefined)
  const observedSession = useRef<SessionInfo | null>(null)
  // Which group and night that observation belongs to: moving between nights
  // is navigation, not a round changing.
  const observedTarget = useRef<string | null>(null)
  // Only the newest load() may write. A slow answer for another night, or for
  // an older call, must never land on top of a newer one.
  const loadSeq = useRef(0)
  const roundChanged = useRef(onRoundChanged)
  useEffect(() => {
    roundChanged.current = onRoundChanged
  }, [onRoundChanged])
  const [celebrateSession, setCelebrateSession] = useState<string | null>(null)
  // The visible cards, tagged with their round and set together with it, so
  // one round's cards never paint against another's. No entry for the round
  // on screen = not fetched yet. Distinct from []: an empty visible set means
  // "sealed for you" (RLS), and treating "still loading" as sealed flashes
  // the seal card at every mount.
  const [cardsOf, setCardsOf] = useState<{ sessionId: string; cards: MemberScorecard[] } | null>(null)
  const scorecards = session && cardsOf?.sessionId === session.id ? cardsOf.cards : undefined
  const [memberRubrics, setMemberRubrics] = useState<MemberRubric[]>([])
  const [blocked, setBlocked] = useState<ReadonlySet<string>>(() => new Set())
  // My own genre rubrics: which categories are "mine" on a genre's card.
  const [myGenreRubrics, setMyGenreRubrics] = useState<Map<GenreKey, GroupRubricRow[] | null>>(new Map())
  const [error, setError] = useState<string | null>(null)
  // Every reload (realtime pings included) refreshes the round's games too.
  const [gamesKey, setGamesKey] = useState(0)

  // ---- living reveal: late scoring + category backfill ----
  const [lateOpen, setLateOpen] = useState(false)
  const [lateScores, setLateScores] = useState<CategoryScores>({})
  /** Opt-in extras switched on for the late card, scored or not. */
  const [lateAdded, setLateAdded] = useState<ReadonlySet<string>>(new Set())
  const [lateLine, setLateLine] = useState('')
  const [lateBusy, setLateBusy] = useState(false)
  // The sliders opened on a card kept on this device (lib/scoreDraft). The
  // take that card carried has no field on a late card, so it is written back
  // untouched.
  const [lateRestored, setLateRestored] = useState(false)
  const draftTake = useRef('')
  const [backfillValues, setBackfillValues] = useState<Record<string, number>>({})
  const [backfillBusy, setBackfillBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // ---- re-rate: a fresh blind round on the same title ----
  const [rerateBusy, setRerateBusy] = useState(false)
  const [rerateError, setRerateError] = useState<string | null>(null)
  const [confirmRerate, setConfirmRerate] = useState(false)

  // ---- share the reveal outward (preview first; see ShareRevealSheet) ----
  const [shareOpen, setShareOpen] = useState(false)

  const load = useCallback(async () => {
    const seq = (loadSeq.current += 1)
    const target = `${group.id}/${viewSessionId ?? 'latest'}`
    try {
      const fetched = viewSessionId
        ? await fetchSessionById(viewSessionId)
        : await fetchLatestSession(group.id)
      if (seq !== loadSeq.current) return
      const previous = observedSession.current
      // The subscription pings for ANY round of the group, and every answer is
      // a fresh object. Keep the one we hold when nothing in it changed, so
      // whatever is keyed on it (the scorer's own load) does not run again.
      const s =
        fetched && previous && JSON.stringify(fetched) === JSON.stringify(previous) ? previous : fetched
      // A revealed round's cards are fetched before the swap and land with it:
      // the blind view stays up until the result is ready, so the Reveal opens
      // on the burst and the count-up, not on a skeleton.
      const revealed =
        s?.state === 'revealed'
          ? await Promise.all([
              fetchAllScorecards(s.id),
              fetchGroupRubrics(group.id).catch((): MemberRubric[] => []),
              fetchMyGenreRubrics(userId).catch(() => new Map<GenreKey, GroupRubricRow[] | null>()),
              fetchMyBlocks().catch(() => []),
            ])
          : null
      if (seq !== loadSeq.current) return

      const moved = previous?.id !== s?.id
      const changed = moved || previous?.state !== s?.state
      const sameTarget = observedTarget.current === target
      if (s && !moved && previous?.state === 'blind' && s.state === 'revealed') setCelebrateSession(s.id)
      else if (moved) setCelebrateSession(null)
      observedSession.current = s
      observedTarget.current = target
      setSession(s)
      setError(null)
      if (moved) {
        // Per-round state leaves with its round (a new one can replace the
        // latest without remounting this component). Same batch as the swap,
        // so the old round's sliders never paint a frame against the new one.
        setLateOpen(false)
        setLateScores({})
        setLateAdded(new Set())
        setLateLine('')
        setLateRestored(false)
        draftTake.current = ''
        setBackfillValues({})
        setActionError(null)
      }
      if (s && revealed) {
        const [cards, rubrics, mine, blocks] = revealed
        setCardsOf({ sessionId: s.id, cards })
        setMemberRubrics(rubrics)
        setMyGenreRubrics(mine)
        setBlocked(new Set(blocks.map((b) => b.userId)))
        setGamesKey((k) => k + 1)
        // Sealed for you: the page IS your card, so it opens on the rows. The
        // card you were filling in when the group went ahead may still be on
        // this device (or saved, never locked): it starts from that. Read once,
        // as the round turns up revealed; from then on the rows are yours.
        if (changed && !cards.some((c) => c.locked)) {
          const kept = readScoreDraft(s.id, userId)
          const rubric = s.rubric ?? []
          const draft =
            kept && (rubric.some((e) => kept.scores[e.key] !== undefined) || kept.oneLiner.trim() !== '') ? kept : null
          const saved = cards.find((c) => c.memberId === userId)
          {
            const rows = roundRowsFor({
              usual: rubrics.find((m) => m.userId === userId)?.rows ?? null,
              own: s.genre ? mine.get(s.genre) : null,
              genre: s.genre,
              snapshot: rubric,
              casual: isCasual,
            })
            setLateScores(seedLateScores(splitRubricForMember(rubric, rows, isCasual), draft?.scores ?? saved?.scores))
            // In a takes round the late card has no one-liner field to show it in.
            setLateLine(s.takesMode === 'off' ? (draft?.oneLiner ?? saved?.oneLiner ?? '').slice(0, 140) : '')
            draftTake.current = draft?.take ?? ''
            setLateRestored(draft !== null)
            setLateOpen(true)
          }
        }
      }
      // A new round started here, or this one revealed: tell the screen.
      if (sameTarget && changed) roundChanged.current?.()
    } catch (err) {
      if (seq !== loadSeq.current) return
      setError(saidWhy(err, 'This night could not load.'))
    }
  }, [group.id, viewSessionId, userId, isCasual])

  async function handleLateScore(sessionId: string) {
    setLateBusy(true)
    setActionError(null)
    try {
      await lateScoreSession(sessionId, lateScores, lateLine.trim() || null)
      clearScoreDraft(sessionId, userId) // locked: nothing left to keep
      void refreshRewards(userId) // a late card still counts for the night
      setCelebrateSession(sessionId)
      // The sliders stay up until the reveal is ready behind them.
      await load()
      setLateOpen(false)
    } catch (err) {
      setActionError(saidWhy(err, 'Your scores did not go in. Try again.'))
    } finally {
      setLateBusy(false)
    }
  }

  async function handleBackfill(sessionId: string, key: string) {
    // A backfilled score is permanent, so it has to be one the member chose:
    // the slider's resting 5 is not an answer.
    const score = backfillValues[key]
    if (score === undefined) return
    setBackfillBusy(key)
    setActionError(null)
    try {
      await backfillCategoryScore(sessionId, key, score)
      await load()
    } catch (err) {
      setActionError(saidWhy(err, 'That score did not save. Try again.'))
    } finally {
      setBackfillBusy(null)
    }
  }

  // Locked scores never change; a changed mind gets a fresh blind round on the
  // same title. Snapshots the group's CURRENT rubric (rules may have evolved
  // since the first night) and the old reveal stays in the log untouched.
  async function handleRerate(s: SessionInfo) {
    setRerateBusy(true)
    setRerateError(null)
    try {
      const latest = await fetchLatestSession(group.id)
      if (latest?.state === 'blind') {
        setRerateError('Finish the current blind round first.')
        return
      }
      const genreIds =
        s.titleTmdbId !== null
          ? ((await fetchTitleDetail(s.titleTmdbId, s.mediaType).catch(() => null))
              ?.genreIds ?? [])
          : []
      // Same as a new round: the group's rule picks the genre, and members'
      // own rubrics for it blend in (lib/genres.ts).
      const genre = genreForTitle(genreIds, group.genreRule)
      const own =
        genre && !isCasual
          ? await fetchGenreRubricsOf(memberRubrics.map((m) => m.userId), genre).catch(
              () => new Map<string, GroupRubricRow[] | null>(),
            )
          : new Map<string, GroupRubricRow[] | null>()
      const rubric = resolveGenreRound({ memberRubrics, genreRubrics: own, genre, genreIds, casual: isCasual })
        .map((e) => ({ key: e.key, label: e.label, weight: e.weight }))
      const started = await createSession(
        group.id,
        userId,
        {
          name: s.titleName,
          year: s.titleYear,
          mediaType: s.mediaType,
          tmdbId: s.titleTmdbId,
          posterPath: s.posterPath,
          // a season or an episode is rated again as itself, not as its show
          part: s.titlePart ? { ...s.titlePart, partName: null } : null,
        },
        rubric,
        genre,
      )
      touchRecentGroup(group.id)
      if (!viewSessionId) await load()
      onRerated?.(started.id)
    } catch (err) {
      setRerateError(saidWhy(err, 'The round could not start. Try again.'))
    } finally {
      setRerateBusy(false)
    }
  }

  useEffect(() => {
    void load()
    const unsubscribe = onSessionChange(group.id, () => void load())
    return () => {
      // Whatever is still in flight was asked for another group or night.
      loadSeq.current += 1
      unsubscribe()
    }
  }, [load, group.id])

  // Back from the background, or a push was tapped: realtime does not replay
  // what it missed. Not on mount, where the effect above already loads.
  const seenTick = useRef(refreshTick)
  useEffect(() => {
    if (seenTick.current === refreshTick) return
    seenTick.current = refreshTick
    void load()
  }, [refreshTick, load])

  // The burst plays once. Left on, the class replays it: CSS restarts an
  // animation whenever its element is shown again, and the screen hides this
  // panel while group Settings is open. Timed from when the Reveal is on
  // screen, not from when it was asked for (a late card asks before its reload).
  const celebrating =
    session?.state === 'revealed' &&
    celebrateSession === session.id &&
    scorecards !== undefined &&
    scorecards.some((c) => c.locked)
  // The lights come up on the picture, wherever the page was when they did.
  useLayoutEffect(() => {
    if (!celebrating) return
    window.scrollTo(0, 0)
    const id = setTimeout(() => setCelebrateSession(null), 1700)
    return () => clearTimeout(id)
  }, [celebrating])

  // A late card in progress stays on this device too (lib/scoreDraft), so
  // leaving mid-score costs nothing. It never leaves the phone; the lock
  // clears it. Opening the sliders is not an edit, so the first pass is skipped.
  const lateDraftFor =
    lateOpen &&
    !lateBusy &&
    session?.state === 'revealed' &&
    scorecards !== undefined &&
    !scorecards.some((c) => c.memberId === userId && c.locked)
      ? session.id
      : null
  const draftingFor = useRef<string | null>(null)
  useEffect(() => {
    if (draftingFor.current !== lateDraftFor) {
      draftingFor.current = lateDraftFor
      return
    }
    if (lateDraftFor === null) return
    writeScoreDraft(lateDraftFor, userId, { scores: lateScores, oneLiner: lateLine, take: draftTake.current })
  }, [lateDraftFor, lateScores, lateLine, userId])

  // The film's own colour, and up only once the scores are this member's to see.
  const lightsUp =
    session?.state === 'revealed' && scorecards !== undefined && scorecards.some((c) => c.locked)
  useGround(session?.posterPath, lightsUp ? 'up' : 'down')
  const backdrop = useBackdrop(session?.titleTmdbId ?? null, session?.mediaType ?? 'movie')

  const memberName = (id: string) =>
    id === userId
      ? 'You'
      : (members.find((m) => m.userId === id)?.displayName ?? 'Member')

  const plainTop = (
    <div className="pt-safe pb-6">
      <BackButton onClick={onBack} />
    </div>
  )
  const loading = (
    <>
      {plainTop}
      <LoadingCards label="Getting the night ready…" />
    </>
  )

  if (error && session === undefined) {
    // Only while nothing has loaded. A failed background reload keeps the
    // round that is already on screen; the next ping or resume tries again.
    return (
      <>
        {plainTop}
        <Problem
          className="bleed-x"
          onRetry={() => {
            setError(null)
            void load()
            // whatever stopped the night probably stopped its names as well
            onRosterStale?.()
          }}
        >
          {error}
        </Problem>
      </>
    )
  }

  if (session === undefined) return loading

  // ---- called off, or nothing here yet ------------------------------------
  if (session === null) {
    return (
      <>
        {plainTop}
        {startRound}
      </>
    )
  }

  // ---- blind round in progress: score it right here -----------------------
  if (session.state === 'blind') {
    return (
      <RoundScorer
        session={session}
        group={group}
        members={members}
        userId={userId}
        onChanged={() => load()}
        onRosterStale={onRosterStale}
        onBack={onBack}
      />
    )
  }

  // ---- revealed: the Mashed result -----------------------------------------
  if (scorecards === undefined) return loading
  const locked = scorecards.filter((s) => s.locked)
  // A draft the viewer saved blind but never locked: seed the sliders with it
  // so those scores aren't silently replaced by flat 5s.
  const myDraft = scorecards.find((s) => s.memberId === userId && !s.locked)
  // Late scoring follows the same split as blind scoring: your own
  // categories are the card (your rubric for the round's genre); the rest
  // are opt-in extras.
  const myLateRows = roundRowsFor({
    usual: memberRubrics.find((m) => m.userId === userId)?.rows ?? null,
    own: session.genre ? myGenreRubrics.get(session.genre) : null,
    genre: session.genre,
    snapshot: session.rubric ?? [],
    casual: isCasual,
  })
  const lateExtraOn = (key: string) => lateScores[key] !== undefined || lateAdded.has(key)
  const toggleLateExtra = (key: string) => {
    const on = lateExtraOn(key)
    setLateAdded((prev) => {
      const next = new Set(prev)
      if (on) next.delete(key)
      else next.add(key)
      return next
    })
    if (on) {
      setLateScores((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
    }
  }
  const titleKey = markKey({
    titleId: session.titleId,
    tmdbId: session.titleTmdbId,
    mediaType: session.mediaType,
    part: session.titlePart,
  })
  /** The late card, wherever it opens: on a sealed night, or under a Reveal. */
  const lateCard = (split: { core: SessionRubricEntry[]; extras: SessionRubricEntry[] }, submit: string, busyLabel: string) => {
    const entries = [...split.core, ...split.extras.filter((e) => lateExtraOn(e.key))]
    return (
      <>
        <ScoreRows
          entries={entries}
          scores={lateScores}
          showWeights={!isCasual}
          disabled={lateBusy}
          userId={userId}
          titleKey={titleKey}
          onScore={(key, v) => setLateScores((prev) => withScore(prev, key, v))}
        />
        {/* In a takes round the take replaces the sentence. */}
        {session.takesMode === 'off' && (
          <OneSentence id="late-one-liner" value={lateLine} disabled={lateBusy} onChange={setLateLine} />
        )}
        <ExtraCategoryChips
          extras={split.extras}
          isOn={lateExtraOn}
          disabled={lateBusy}
          onToggle={toggleLateExtra}
          className="py-7"
        />
        {actionError && <Problem className="bleed-x mt-0.5">{actionError}</Problem>}
        <LockBand left={unscored(entries, lateScores)} disabled={lateBusy} onLock={() => void handleLateScore(session.id)}>
          {lateBusy ? busyLabel : submit}
        </LockBand>
      </>
    )
  }
  if (locked.length === 0) {
    // Revealed, but SEALED for you: RLS hides everyone's scores until your
    // own card is locked, so scoring here is still genuinely blind, and the
    // lights stay down.
    const sealedRubric = session.rubric ?? []
    const sealedSplit = splitRubricForMember(sealedRubric, myLateRows, isCasual)
    const sealedEntries = [...sealedSplit.core, ...sealedSplit.extras.filter((e) => lateExtraOn(e.key))]
    return (
      <>
        <ScoringTop
          title={session.titleName}
          tmdbId={session.titleTmdbId}
          mediaType={session.mediaType}
          posterPath={session.posterPath}
          members={members}
          userId={userId}
          running={
            Object.keys(lateScores).length > 0
              ? memberWeightedScore(lateScores, weightsFromRubric(sealedRubric))
              : null
          }
          set={sealedEntries.length - unscored(sealedEntries, lateScores).length}
          total={sealedEntries.length}
          onBack={onBack}
        />
        <div className="py-5">
          <h2 className="t-h3">They went ahead without your card.</h2>
          <p className="t-body mt-1.5 text-muted">
            Their scores stay sealed until yours are in, then the Mashed counts you too.
            {lateRestored && ' What you had set is still here.'}
          </p>
          <EnvelopeNote sessionId={session.id} members={members} />
        </div>
        {lateCard(sealedSplit, 'Lock it in', 'Opening…')}
        <Action onClick={onStartNext} className="mt-6">
          Start the next round instead
        </Action>
      </>
    )
  }

  // The session's snapshot is the rubric of record for this reveal.
  const rubric = session.rubric ?? []
  const weights = weightsFromRubric(rubric)
  const categoryKeys = rubric.map((e) => e.key)
  const labelFor = (key: string) => rubric.find((e) => e.key === key)?.label ?? key
  const lateSplit = splitRubricForMember(rubric, myLateRows, isCasual)

  // The reveal stays open: a member with no locked card can add scores, and a
  // locked member fills in categories the rubric gained since (snapshot keys
  // they lack, plus enabled categories from the group's CURRENT mashed rubric).
  const myCard = locked.find((s) => s.memberId === userId)
  const effectiveNow = mashRubrics(memberRubrics)
  const labelForAny = (key: string) =>
    rubric.find((e) => e.key === key)?.label ??
    effectiveNow.find((r) => r.key === key)?.label ??
    catalogCategory(key)?.label ??
    key
  // Only nag about categories YOU carry: a deliberately skipped extra is a
  // choice, not a gap. (No personal rubric yet -> fall back to everything.)
  const myKeys = new Set(
    (myLateRows ?? []).filter((r) => r.enabled).map((r) => r.key),
  )
  const missingKeys = myCard
    ? [...new Set([...categoryKeys, ...effectiveNow.map((r) => r.key)])].filter(
        (k) =>
          (myKeys.size === 0 || myKeys.has(k)) && typeof myCard.scores[k] !== 'number',
      )
    : []

  const result = analyze(categoryKeys, scorecards, weights)
  const weightTotal = rubric.reduce((sum, e) => sum + e.weight, 0)
  const leaderboard = [...result.perMember]
    .filter((m) => m.locked)
    .sort((a, b) => b.weighted - a.weighted)

  // "In one sentence" quotes, leaderboard order. Only members who wrote one,
  // and never someone you blocked: their score is the group's, their words are not.
  const oneLiners = leaderboard.flatMap((m) => {
    const line = locked.find((s) => s.memberId === m.memberId)?.oneLiner
    return line && !blocked.has(m.memberId) ? [{ memberId: m.memberId, line }] : []
  })

  const categories = rubric
    .map((entry) => {
      const stat = categoryStat(entry.key, locked)
      return {
        id: entry.key,
        label: entry.label,
        weightPct: weightTotal > 0 ? Math.round((entry.weight / weightTotal) * 100) : 0,
        mean: stat?.mean ?? 0,
        min: stat?.min ?? 0,
        max: stat?.max ?? 0,
        dots: locked
          .filter((s) => typeof s.scores[entry.key] === 'number')
          .map((s) => ({ memberId: s.memberId, score: s.scores[entry.key] })),
      }
    })
    // an extra everybody skipped has no scores to plot
    .filter((c) => c.dots.length > 0)

  const aligned = result.mostUnited
  const clash = result.mostContested
  const outlier = result.outlier
  const headline = aligned && clash ? revealHeadline(aligned, clash, labelFor) : null
  const brokeAway = outlier ? members.find((m) => m.userId === outlier.memberId) : undefined
  const mashedText = formatScore(result.mashed)
  const openTitle =
    session.titleTmdbId !== null && onOpenTitle
      ? () => onOpenTitle(session.titleTmdbId!, session.mediaType, { part: session.titlePart })
      : undefined
  /** The entrance, on the one visit where the lights come up. */
  const land = (ms: number) => (celebrating ? { className: 'mp-land', style: { animationDelay: `${ms}ms` } } : {})

  return (
    <div className={celebrating ? 'mp-lights-up bleed bg-bg' : ''}>
      <div className="bleed-x relative">
        <div style={{ height: 'calc(244px + env(safe-area-inset-top))' }}>
          <Still
            backdropPath={backdrop}
            posterPath={session.posterPath}
            lights="up"
            className={`h-full ${celebrating ? 'mp-lights-still' : ''}`}
          />
        </div>
        <button
          type="button"
          onClick={onBack}
          className="t-row absolute left-0 flex h-12 items-center gap-2.5 bg-bg pl-5 pr-4 active:bg-surface"
          style={{ top: 'calc(env(safe-area-inset-top) + 14px)' }}
        >
          <Arrow className="rotate-180" /> Back
        </button>
      </div>

      <div {...land(300)}>
        <div className="flex items-end gap-3.5 pt-6">
          <BigNumber>{mashedText}</BigNumber>
          <div className="min-w-0 pb-0.5">
            <p className="t-h3">Mashed</p>
            <button
              type="button"
              onClick={openTitle}
              disabled={!openTitle}
              className="t-body -mb-2 line-clamp-4 min-h-11 break-words text-left font-semibold leading-tight"
            >
              {session.titleName}
            </button>
          </div>
        </div>
      </div>
      {headline && (
        <div {...land(450)}>
          <h1 className="t-h1 pt-6" style={{ fontSize: 49 }}>
            <Headline>{headline}</Headline>
          </h1>
        </div>
      )}
      <div {...land(580)}>
        <ul className="flex flex-wrap gap-x-3.5 gap-y-4 pb-7 pt-6">
          {leaderboard.map((m) => {
            const who = members.find((x) => x.userId === m.memberId)
            return (
              <li key={m.memberId} className="flex items-center gap-[7px]">
                <Avatar
                  avatarKey={who?.avatarKey}
                  displayName={who?.displayName ?? 'Member'}
                  color={colorForMember(members, m.memberId)}
                  size={36}
                />
                <span>
                  <span className="t-small block font-semibold leading-none">{memberName(m.memberId)}</span>
                  <span className="t-num mt-1 block" style={{ fontSize: 22 }}>
                    {formatScore(m.weighted)}
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
      </div>

      {/* ---- the reveal stays open: score it late ---- */}
      {!myCard && (
        <section className="pb-10">
          <h2 className="t-h2">You have not scored this one.</h2>
          <p className="t-body mb-4 mt-2">The Mashed is the score so far. Add yours any time and it counts you too.</p>
          {lateOpen ? (
            lateCard(lateSplit, 'Add my scores', 'Adding…')
          ) : (
            <CtaButton
              bleed
              arrow
              onClick={() => {
                setLateScores(seedLateScores(lateSplit, myDraft?.scores))
                setLateLine(myDraft?.oneLiner ?? '')
                setLateOpen(true)
              }}
            >
              Add my scores
            </CtaButton>
          )}
        </section>
      )}

      <div {...land(700)}>
      {/* ---- someone left the group on this one: the dark block ---- */}
      {outlier && (
        <section className="bleed bg-dim pb-6 pt-7 text-light">
          <h2 className="t-h2" style={{ fontSize: 35 }}>
            {memberName(outlier.memberId)} broke away on {labelFor(outlier.category)}:
          </h2>
          <div className="mt-6 flex items-end justify-between gap-3">
            <p className="relative flex items-start">
              <span
                className="-ml-1.5 block font-medium leading-[.72] [font-stretch:75%]"
                style={{ fontSize: outlier.score === 10 ? 'min(208px, 53.4vw)' : 'min(280px, 71.8vw)', letterSpacing: '-.03em' }}
              >
                {outlier.score}
              </span>
              <span className="-ml-3 -mt-2">
                <Avatar
                  avatarKey={brokeAway?.avatarKey}
                  displayName={brokeAway?.displayName ?? 'Member'}
                  color={colorForMember(members, outlier.memberId)}
                  size={64}
                />
              </span>
            </p>
            <p className="text-right">
              <span className="t-body block font-semibold">against the group's</span>
              <span className="t-mash mt-4 block" style={{ fontSize: 'min(104px, 26.7vw)' }}>
                {formatScore(outlier.mean)}
              </span>
            </p>
          </div>
        </section>
      )}
      {/* the debrief: the reveal is the trigger, the thread is the room */}
      {clash && onDiscuss && session.titleTmdbId !== null && (
        <CtaButton
          bleed
          arrow
          onClick={() =>
            onDiscuss(
              session.titleTmdbId!,
              session.mediaType,
              discussSeedFor(clash.category, labelFor(clash.category)),
              session.titlePart,
            )
          }
        >
          Talk it out
        </CtaButton>
      )}
      </div>

      {/* ---- The Shape: the film as one line each, laid over each other ---- */}
      {myCard && (
        <RoundLines
          sessionId={session.id}
          mediaType={session.mediaType}
          createdAt={session.createdAt}
          members={members}
          userId={userId}
          revealed
          refreshKey={gamesKey}
        />
      )}
      <Action
        onClick={() => setShareOpen(true)}
        className="mt-3"
        icon={
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" aria-hidden>
            <path d="M12 15V3M7 7.5 12 2.5l5 5M4 12v9h16v-9" />
          </svg>
        }
      >
        Share this night
      </Action>

      {/* ---- The games: the fight over the split, then the best take. Both
           open per member exactly when the scores do (server-side). ---- */}
      <RoundGames
        sessionId={session.id}
        posterPath={session.posterPath}
        members={members}
        userId={userId}
        refreshKey={gamesKey}
        onSettled={onGamesSettled}
      />

      {/* ---- The Empty Chair: guesses about whoever missed the night ---- */}
      {myCard && (
        <EmptyChair
          sessionId={session.id}
          rubric={rubric}
          weights={weights}
          cards={new Map(locked.map((c) => [c.memberId, c.scores]))}
          members={members}
          userId={userId}
          refreshKey={gamesKey}
        />
      )}

      {/* ---- every member's score, per category ---- */}
      <section className="pt-11">
        <SectionTitle note={clash && clash.range > 0 ? 'The longer the bar, the further apart you were.' : undefined} className="!mb-5">
          Who gave what
        </SectionTitle>
        <WhoGaveWhat
          categories={categories}
          splitKey={clash && clash.range > 1 ? clash.category : null}
          members={members}
          userId={userId}
          cards={locked.length}
        />
      </section>

      {/* ---- In one sentence: everyone's blind takeaway, dropped together.
           Two 8s can hide opposite readings; this is where that shows. ---- */}
      {oneLiners.length > 0 && (
        <section className="pt-11">
          <SectionTitle className="!mb-5">In one sentence</SectionTitle>
          {oneLiners.map((q) => {
            const who = members.find((m) => m.userId === q.memberId)
            return (
              <figure key={q.memberId} className="mb-6 flex items-start gap-3">
                <Avatar
                  avatarKey={who?.avatarKey}
                  displayName={who?.displayName ?? 'Member'}
                  color={colorForMember(members, q.memberId)}
                  size={44}
                />
                <div className="min-w-0 flex-1">
                  <blockquote className="t-h3 text-pretty font-semibold" style={{ fontSize: 24, lineHeight: 1.14 }}>
                    {q.line}
                  </blockquote>
                  <figcaption className="t-small mt-1">{memberName(q.memberId)}</figcaption>
                </div>
              </figure>
            )
          })}
        </section>
      )}

      {/* ---- the rubric grew: fill in just the gap. A chore, so it waits
           under the result. ---- */}
      {myCard && missingKeys.length > 0 && (
        <section className="pt-8">
          <SectionTitle
            note={`New ${missingKeys.length === 1 ? 'category' : 'categories'} since this night. Add your score and the Mashed moves; what is locked never changes.`}
          >
            The rubric grew
          </SectionTitle>
          {missingKeys.map((key) => (
            <div key={key} className="bleed-x mb-3">
              <ScoreRow
                label={labelForAny(key)}
                value={backfillValues[key]}
                disabled={backfillBusy !== null}
                active={backfillValues[key] !== undefined}
                onChange={(v) => setBackfillValues((prev) => withScore(prev, key, v))}
              />
              {/* The score is permanent, so it takes a second tap, and never a
                  number nobody chose. */}
              {backfillValues[key] !== undefined && (
                <CtaButton disabled={backfillBusy !== null} onClick={() => void handleBackfill(session.id, key)}>
                  {backfillBusy === key ? 'Saving…' : `Add my ${backfillValues[key]} for ${labelForAny(key)}`}
                </CtaButton>
              )}
            </div>
          ))}
          {actionError && <Problem className="bleed-x mt-2">{actionError}</Problem>}
        </section>
      )}

      <div className="pt-6">
        {/* how the number was made (the group's own, step by step) */}
        <MashMath
          rubric={rubric}
          scorecards={locked}
          userId={userId}
          memberName={memberName}
          mashed={result.mashed}
        />

        {/* Re-rating starts a fresh blind card for EVERYONE, so it asks first:
            the same operation names its cost in GroupInviteSheet too. */}
        {confirmRerate ? (
          <div className="py-3">
            <Ask
              question={`Score ${session.titleName} again?`}
              note="Everyone gets a fresh blind card. This night stays in the log as it is."
              tone="main"
              yes="Start it"
              no="Not now"
              busy={rerateBusy}
              busyLabel="Starting…"
              onYes={() => void handleRerate(session)}
              onNo={() => setConfirmRerate(false)}
            />
          </div>
        ) : (
          <Action onClick={() => setConfirmRerate(true)} disabled={rerateBusy}>
            Rate it again
          </Action>
        )}
        {rerateError && <Problem className="bleed-x mt-2">{rerateError}</Problem>}
      </div>

      {/* ---- the way forward, and someone with opinions about it ---- */}
      <section className="pt-8">
        <div className="relative z-10 flex items-end">
          <Mascot className="-mb-3 -ml-1.5 w-[min(200px,51vw)] shrink-0" />
          <h2 className="t-h2 mb-16 ml-1" style={{ fontSize: 'min(33px, 8.4vw)' }}>
            What are we watching next?
          </h2>
        </div>
        <CtaButton bleed arrow onClick={onStartNext} className="mp-last">
          Start the next round
        </CtaButton>
      </section>

      {/* The card is built field by field from aggregates. Nothing personal is
          in scope here, so nothing personal can end up in the image. */}
      {shareOpen && (
        <ShareRevealSheet
          card={{
            groupName: group.name,
            titleName: session.titleName,
            titleYear: session.titleYear,
            mediaType: session.mediaType,
            posterPath: session.posterPath,
            backdropPath: backdrop,
            mashed: result.mashed,
            spread: result.spread,
            raters: result.lockedCount,
            headline,
          }}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  )
}
