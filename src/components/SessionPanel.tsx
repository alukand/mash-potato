import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { analyze, categoryStat, formatScore } from '../lib/scoring'
import type { CategoryScores, CategoryStat, MemberScorecard } from '../lib/scoring'
import { scoreColor } from '../lib/scoreColor'
import { weightsFromRubric } from '../lib/mapping'
import {
  backfillCategoryScore,
  createSession,
  fetchAllScorecards,
  fetchGenreRubricsOf,
  fetchGroupRubrics,
  fetchLatestSession,
  fetchMyGenreRubrics,
  fetchSessionById,
  fetchTitleDetail,
  lateScoreSession,
  onSessionChange,
  posterUrl,
} from '../lib/api'
import type { GroupInfo, GroupRubricRow, MemberInfo, SessionInfo } from '../lib/api'
import { colorForMember } from '../lib/palette'
import { touchRecentGroup } from '../lib/activeGroup'
import { catalogCategory, mashRubrics, splitRubricForMember } from '../lib/rubricCatalog'
import { genreDef, genreForTitle, resolveGenreRound, roundRowsFor } from '../lib/genres'
import type { GenreKey } from '../lib/genres'
import type { MemberRubric } from '../lib/rubricCatalog'
import { Avatar } from './avatars'
import { CtaButton, ExtraCategoryChips, ScoreSliderRow, fieldClassSm } from './ui'
import { RoundScorer } from './RoundScorer'
import { ShareRevealSheet } from './ShareRevealSheet'
import { ScoreRing } from './ScoreRing'
import { MashMath } from './MashMath'
import { LoadingCards, RevealBurst } from './Moments'
import { RoundGames } from './RoundGames'
import { refreshRewards } from '../lib/rewardsStore'
import { clearScoreDraft, readScoreDraft, writeScoreDraft } from '../lib/scoreDraft'
import type { TitlePart } from '../lib/titleParts'
import type { OpenTitle } from '../lib/urlState'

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
  /** A re-rate round started: jump the view back to the (new) latest round. */
  onViewLatest?: () => void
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
}

// The group's latest session, live: blind rounds show invite + lock progress,
// and the moment the reveal fires (realtime) the full Mashed layout drops in.
// Lives on the GROUP tab — Home is the cross-group dashboard.

/** Position of a 1..10 score along the plot track, as a percentage. */
const pct = (score: number) => ((score - 1) / 9) * 100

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
 * Which headline the Reveal is making. ONE source of truth for the branching,
 * rendered two ways: as colored JSX on screen, as flat text on the shareable
 * card. The awkward case is real — when one category wins BOTH crowns, naming
 * a united AND a split category produces "United on Story. Split over Story."
 * — so the branch has to be decided once, not re-derived per renderer.
 */
type RevealHeadline =
  | { kind: 'sweptAgree' }
  | { kind: 'sweptSplit'; range: number }
  | {
      kind: 'split'
      united: string
      contested: string
      // The words follow the size of the gaps: "United" on a 4-point range or
      // "Split" over a 1-point one would contradict the numbers under them.
      unitedLead: 'United on' | 'Closest on'
      contestedLead: 'Split over' | 'Barely apart, even on'
    }

function revealHeadline(
  united: CategoryStat,
  contested: CategoryStat,
  labelFor: (key: string) => string,
): RevealHeadline {
  if (united.category !== contested.category) {
    return {
      kind: 'split',
      united: labelFor(united.category),
      contested: labelFor(contested.category),
      unitedLead: united.range >= 3 ? 'Closest on' : 'United on',
      contestedLead: contested.range <= 1 ? 'Barely apart, even on' : 'Split over',
    }
  }
  return contested.range === 0
    ? { kind: 'sweptAgree' }
    : { kind: 'sweptSplit', range: contested.range }
}

function headlineText(h: RevealHeadline): string {
  if (h.kind === 'sweptAgree') return 'Same wavelength, every category.'
  if (h.kind === 'sweptSplit') return `Split by ${h.range}, every category.`
  return `${h.unitedLead} ${h.united}. ${h.contestedLead} ${h.contested}.`
}

/** A range in words: "1 point apart", "7 points apart". */
const pointsApart = (range: number) => `${range} ${range === 1 ? 'point' : 'points'} apart`

/**
 * The late card's starting sliders: your categories at the midpoint unless
 * `from` already scored them, and an extra only when it did. Keys the round's
 * rubric does not carry are left behind.
 */
function seedLateScores(
  split: { core: { key: string }[]; extras: { key: string }[] },
  from: CategoryScores | undefined,
): CategoryScores {
  const scores: CategoryScores = {}
  for (const e of split.core) scores[e.key] = typeof from?.[e.key] === 'number' ? from[e.key] : 5
  for (const e of split.extras) if (typeof from?.[e.key] === 'number') scores[e.key] = from[e.key]
  return scores
}

export function SessionPanel({
  group,
  members,
  userId,
  viewSessionId = null,
  startRound,
  onStartNext,
  onViewLatest,
  onDiscuss,
  onOpenTitle,
  onGamesSettled,
  refreshTick,
  onRoundChanged,
  onRosterStale,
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
  // My own genre rubrics: which categories are "mine" on a genre's card.
  const [myGenreRubrics, setMyGenreRubrics] = useState<Map<GenreKey, GroupRubricRow[] | null>>(new Map())
  const [error, setError] = useState<string | null>(null)
  // Every reload (realtime pings included) refreshes the round's games too.
  const [gamesKey, setGamesKey] = useState(0)

  // ---- living reveal: late scoring + category backfill ----
  const [lateOpen, setLateOpen] = useState(false)
  const [lateScores, setLateScores] = useState<CategoryScores>({})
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
        setLateLine('')
        setLateRestored(false)
        draftTake.current = ''
        setBackfillValues({})
        setActionError(null)
      }
      if (s && revealed) {
        const [cards, rubrics, mine] = revealed
        setCardsOf({ sessionId: s.id, cards })
        setMemberRubrics(rubrics)
        setMyGenreRubrics(mine)
        setGamesKey((k) => k + 1)
        // Sealed for you, and the card you were filling in when the group went
        // ahead is still on this device: open the sliders on it. Read once, as
        // the round turns up revealed; from then on the sliders are yours.
        if (changed && !cards.some((c) => c.locked)) {
          const draft = readScoreDraft(s.id, userId)
          const rubric = s.rubric ?? []
          if (
            draft &&
            (rubric.some((e) => draft.scores[e.key] !== undefined) || draft.oneLiner.trim() !== '')
          ) {
            const rows = roundRowsFor({
              usual: rubrics.find((m) => m.userId === userId)?.rows ?? null,
              own: s.genre ? mine.get(s.genre) : null,
              genre: s.genre,
              snapshot: rubric,
              casual: isCasual,
            })
            setLateScores(seedLateScores(splitRubricForMember(rubric, rows, isCasual), draft.scores))
            // In a takes round the late card has no one-liner field to show it in.
            setLateLine(s.takesMode === 'off' ? draft.oneLiner.slice(0, 140) : '')
            draftTake.current = draft.take
            setLateRestored(true)
            setLateOpen(true)
          }
        }
      }
      // A new round started here, or this one revealed: tell the screen.
      if (sameTarget && changed) roundChanged.current?.()
    } catch (err) {
      if (seq !== loadSeq.current) return
      setError(err instanceof Error ? err.message : 'Load failed')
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
      setActionError(err instanceof Error ? err.message : 'Could not add your scores')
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
      setActionError(err instanceof Error ? err.message : 'Could not save that score')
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
    setConfirmRerate(false)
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
      await createSession(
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
      onViewLatest?.()
    } catch (err) {
      setRerateError(err instanceof Error ? err.message : 'Could not start the round')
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
  useEffect(() => {
    if (!celebrating) return
    const id = setTimeout(() => setCelebrateSession(null), 1500)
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

  const memberName = (id: string) =>
    id === userId
      ? 'You'
      : (members.find((m) => m.userId === id)?.displayName ?? 'Member')

  if (error && session === undefined) {
    // Only while nothing has loaded. A failed background reload keeps the
    // round that is already on screen; the next ping or resume tries again.
    return (
      <div className="mp-rise py-6 text-center">
        <p role="alert" className="text-[13px] leading-snug text-coral">
          {error}
        </p>
        <button
          type="button"
          onClick={() => {
            setError(null)
            void load()
          }}
          className="mt-3 rounded-full border border-line px-5 py-2.5 text-[12px] font-semibold text-muted transition-colors hover:text-text active:bg-surface-2"
        >
          Try again
        </button>
      </div>
    )
  }

  if (session === undefined) {
    return <LoadingCards label="Getting your round ready…" />
  }

  // ---- no sessions yet: the start-a-round block takes the stage -----------
  if (session === null) {
    return <>{startRound}</>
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
      />
    )
  }

  // ---- revealed: the Mashed result -----------------------------------------
  if (scorecards === undefined) {
    return <LoadingCards label="Getting your round ready…" />
  }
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
  const toggleLateExtra = (key: string) =>
    setLateScores((prev) => {
      if (prev[key] !== undefined) {
        const next = { ...prev }
        delete next[key]
        return next
      }
      return { ...prev, [key]: 5 }
    })
  // The way forward, on the revealed footer and under the sealed card alike:
  // a member the round went ahead without can still start the next one.
  const startNext = (
    <CtaButton onClick={onStartNext} className="w-full py-3.5 text-[14px]">
      Start the next round
    </CtaButton>
  )
  if (locked.length === 0) {
    // Revealed, but SEALED for you: RLS hides everyone's scores until your
    // own card is locked, so scoring here is still genuinely blind.
    const sealedRubric = session.rubric ?? []
    const sealedSplit = splitRubricForMember(sealedRubric, myLateRows, isCasual)
    const sealedEntries = [
      ...sealedSplit.core,
      ...sealedSplit.extras.filter((e) => lateScores[e.key] !== undefined),
    ]
    return (
      <>
      <section className="mp-rise mp-card rounded-[26px] p-6">
        <div className="flex items-center justify-between gap-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted">
            {session.mediaType === 'movie' ? 'Film' : 'TV'}
            {session.titleYear ? ` ${session.titleYear}` : ''}
          </p>
          <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-teal/30 bg-teal/10 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wide text-teal">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="4" y="10" width="16" height="11" rx="2.5" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3" />
            </svg>
            Sealed
          </span>
        </div>
        <h2 className="mt-2 font-display text-[27px] font-semibold leading-[1.05]">
          {session.titleName}
        </h2>
        {session.genre && (
          <p className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
            Scored as {genreDef(session.genre).label}
          </p>
        )}
        <p className="mt-3 text-[13px] leading-snug text-muted">
          The reveal is in, sealed for you until you score. Lock in your card and the
          group's scores open up, with yours folded into the Mashed.
        </p>
        {lateOpen ? (
          <>
            {lateRestored && (
              <p className="mt-2 text-[13px] leading-snug text-muted">
                Your scores so far are still here.
              </p>
            )}
            <div className="mt-2">
              {sealedEntries.map((entry) => (
                <ScoreSliderRow
                  key={entry.key}
                  className="border-t border-line/40 py-3"
                  label={entry.label}
                  value={lateScores[entry.key] ?? 5}
                  disabled={lateBusy}
                  onChange={(v) => setLateScores((prev) => ({ ...prev, [entry.key]: v }))}
                />
              ))}
            </div>
            <ExtraCategoryChips
              extras={sealedSplit.extras}
              isOn={(key) => lateScores[key] !== undefined}
              disabled={lateBusy}
              onToggle={toggleLateExtra}
              className="mt-3"
            />
            {/* In a takes round the take replaces the one-liner. */}
            {session.takesMode === 'off' && (
              <input
                type="text"
                maxLength={140}
                value={lateLine}
                disabled={lateBusy}
                onChange={(e) => setLateLine(e.target.value)}
                placeholder="In one sentence, what was it about? (optional)"
                className={`${fieldClassSm} mt-2 w-full disabled:opacity-60`}
              />
            )}
            <CtaButton
              tone="teal"
              disabled={lateBusy || Object.keys(lateScores).length === 0}
              onClick={() => void handleLateScore(session.id)}
              className="mt-2 w-full py-3 text-[13px]"
            >
              {lateBusy ? 'Opening…' : 'Lock in and open the reveal'}
            </CtaButton>
          </>
        ) : (
          <CtaButton
            onClick={() => {
              // your categories at the midpoint; drafted extras ride along
              setLateScores(seedLateScores(sealedSplit, myDraft?.scores))
              setLateLine(myDraft?.oneLiner ?? '')
              setLateOpen(true)
            }}
            className="mt-4 w-full py-3 text-[13px]"
          >
            Add your scores
          </CtaButton>
        )}
        {actionError && (
          <p role="alert" className="mt-2 text-[13px] leading-snug text-coral">
            {actionError}
          </p>
        )}
      </section>
      <div className="mp-rise mt-4">{startNext}</div>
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
  const youWeighted = result.perMember.find((m) => m.memberId === userId)?.weighted ?? null
  const delta =
    youWeighted !== null && result.mashed !== null ? youWeighted - result.mashed : null
  const weightTotal = rubric.reduce((sum, e) => sum + e.weight, 0)
  const leaderboard = [...result.perMember]
    .filter((m) => m.locked)
    .sort((a, b) => b.weighted - a.weighted)

  // "In one sentence" quotes, leaderboard order. Only members who wrote one.
  const oneLiners = leaderboard.flatMap((m) => {
    const line = locked.find((s) => s.memberId === m.memberId)?.oneLiner
    return line ? [{ memberId: m.memberId, line }] : []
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

  return (
    <>
      {/* The celebration only mounts inside the already-authorized Reveal. */}
      <section className={`mp-rise mp-card relative rounded-[26px] p-6 ${celebrateSession === session.id ? 'mp-reveal-stage' : ''}`}>
        {celebrateSession === session.id && <RevealBurst />}
        <button
          type="button"
          disabled={session.titleTmdbId === null || !onOpenTitle}
          onClick={() =>
            session.titleTmdbId !== null &&
            onOpenTitle?.(session.titleTmdbId, session.mediaType, { part: session.titlePart })
          }
          className="group -mx-2 flex w-full items-start gap-4 rounded-2xl px-2 py-1 text-left transition-colors active:bg-surface-2 disabled:cursor-default disabled:active:bg-transparent"
        >
          <div
            aria-hidden
            className="relative grid h-[84px] w-14 shrink-0 place-items-center overflow-hidden rounded-xl font-display text-2xl font-semibold text-bg transition-transform group-active:scale-95"
            style={{ backgroundImage: 'linear-gradient(160deg, #E7B24E, #E07A5F)' }}
          >
            {session.posterPath ? (
              <img
                src={posterUrl(session.posterPath)}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
              />
            ) : (
              session.titleName.charAt(0)
            )}
            <span className="mp-poster-grain" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted">
                {session.mediaType === 'movie' ? 'Film' : 'TV'}
                {session.titleYear ? ` ${session.titleYear}` : ''}
              </p>
              <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-teal/30 bg-teal/10 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wide text-teal">
                <span className="h-1.5 w-1.5 rounded-full bg-teal" />
                Revealed
              </span>
            </div>
            <h2 className="mt-1.5 font-display text-[27px] font-semibold leading-[1.05] transition-colors group-hover:text-teal">
              {session.titleName}
            </h2>
            {session.genre && (
              <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                Scored as {genreDef(session.genre).label}
              </p>
            )}
          </div>
        </button>

        <div className="mt-6 flex items-center gap-4">
          <ScoreRing key={session.id} value={result.mashed} size={150} stroke={11} />
          <ul className="flex min-w-0 flex-1 flex-col gap-1">
            {leaderboard.map((m) => {
              const isYou = m.memberId === userId
              return (
                <li
                  key={m.memberId}
                  className={`flex items-center justify-between rounded-lg px-2 py-1.5 ${
                    isYou ? 'bg-gold/10' : ''
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: colorForMember(members, m.memberId) }}
                    />
                    <span
                      className={`truncate text-[13px] ${isYou ? 'font-semibold text-gold' : ''}`}
                    >
                      {memberName(m.memberId)}
                    </span>
                  </span>
                  <span
                    className={`tabular font-mono text-[13px] ${
                      isYou ? 'font-semibold text-gold' : 'text-muted'
                    }`}
                  >
                    {formatScore(m.weighted)}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>

        {/* Your distance from the group leads; the count only shows while
            cards are still out (3/3 says nothing the list above doesn't). */}
        <div className="mt-5 flex items-center justify-between gap-3 border-t border-line/60 pt-4 font-mono text-[10px] uppercase tracking-[0.14em]">
          {delta !== null ? (
            <span className="text-gold">
              You {`${delta >= 0 ? '+' : '−'}${formatScore(Math.abs(delta))}`} vs group
            </span>
          ) : (
            <span aria-hidden />
          )}
          <span className="text-right text-muted">
            {result.lockedCount < result.totalCount && (
              <>
                <span className="text-text">
                  {result.lockedCount}/{result.totalCount}
                </span>{' '}
                locked,{' '}
              </>
            )}
            spread <span className="text-text">{formatScore(result.spread)}</span>
          </span>
        </div>
      </section>

      {/* ---- the reveal stays open: score it late ---- */}
      {!myCard && (
        <section className="mp-rise mp-card mt-4 rounded-[26px] p-5">
          <p className="text-[14px] font-semibold leading-snug">
            You haven't scored this one
          </p>
          <p className="mt-1 text-[13px] leading-snug text-muted">
            The Mashed is the score so far. Add yours anytime and it recomputes with you
            in it.
          </p>
          {lateOpen ? (
            <>
              <div className="mt-2">
                {[
                  ...lateSplit.core,
                  ...lateSplit.extras.filter((e) => lateScores[e.key] !== undefined),
                ].map((entry) => (
                  <ScoreSliderRow
                    key={entry.key}
                    className="border-t border-line/40 py-3"
                    label={entry.label}
                    value={lateScores[entry.key] ?? 5}
                    disabled={lateBusy}
                    onChange={(v) => setLateScores((prev) => ({ ...prev, [entry.key]: v }))}
                  />
                ))}
              </div>
              <ExtraCategoryChips
                extras={lateSplit.extras}
                isOn={(key) => lateScores[key] !== undefined}
                disabled={lateBusy}
                onToggle={toggleLateExtra}
                className="mt-3"
              />
              {session.takesMode === 'off' && (
                <input
                  type="text"
                  maxLength={140}
                  value={lateLine}
                  disabled={lateBusy}
                  onChange={(e) => setLateLine(e.target.value)}
                  placeholder="In one sentence, what was it about? (optional)"
                  className={`${fieldClassSm} mt-2 w-full disabled:opacity-60`}
                />
              )}
              <CtaButton
                tone="teal"
                disabled={lateBusy || Object.keys(lateScores).length === 0}
                onClick={() => void handleLateScore(session.id)}
                className="mt-2 w-full py-2.5 text-[13px]"
              >
                {lateBusy ? 'Adding…' : 'Fold my scores into the Mashed'}
              </CtaButton>
            </>
          ) : (
            <CtaButton
              onClick={() => {
                setLateScores(seedLateScores(lateSplit, myDraft?.scores))
                setLateLine(myDraft?.oneLiner ?? '')
                setLateOpen(true)
              }}
              className="mt-3 w-full py-2.5 text-[13px]"
            >
              Add your scores
            </CtaButton>
          )}
          {actionError && (
            <p role="alert" className="mt-2 text-[13px] leading-snug text-coral">
              {actionError}
            </p>
          )}
        </section>
      )}

      {/* ---- The Reveal: disagreement as a headline (the moat) ---- */}
      {aligned && clash && headline && (
        <section className="mp-rise mt-8 px-1" style={{ animationDelay: '80ms' }}>
          <div
            aria-hidden
            className="mb-5 h-px w-full"
            style={{
              background:
                'linear-gradient(90deg, color-mix(in oklab, var(--color-teal) 45%, transparent), var(--color-line) 40%, transparent)',
            }}
          />
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-teal">
            The Reveal
          </p>
          <h3 className="mt-2.5 font-display text-[27px] font-medium leading-[1.22]">
            {/* Bricolage carries no italic (faux-oblique only); the stress
                comes from color + a true weight step instead. */}
            {headline.kind === 'sweptAgree' ? (
              <>
                Same wavelength, <span className="font-semibold text-teal">every category</span>.
              </>
            ) : headline.kind === 'sweptSplit' ? (
              <>
                Split by {headline.range},{' '}
                <span className="font-semibold text-coral">every category</span>.
              </>
            ) : (
              <>
                {headline.unitedLead}{' '}
                <span className="font-semibold text-teal">{headline.united}</span>.{' '}
                {headline.contestedLead}{' '}
                <span className="font-semibold text-coral">{headline.contested}</span>.
              </>
            )}
          </h3>
          {/* The headline's numbers, in words. A sweep already says its
              range in the headline, so only a real split gets the line. */}
          {aligned.category !== clash.category && (
            <p className="mt-2 text-[13px] leading-snug text-muted">
              {aligned.range === 0 ? 'Identical' : pointsApart(aligned.range)} on{' '}
              {labelFor(aligned.category)}, {pointsApart(clash.range)} on {labelFor(clash.category)}.
            </p>
          )}
          {/* Only when someone really broke away (lib/scoring decides); it
              reads on from the ranges, so it sits right under them. */}
          {outlier && (
            <div className="mt-3 flex items-center gap-2.5">
              <Avatar
                avatarKey={members.find((m) => m.userId === outlier.memberId)?.avatarKey}
                displayName={memberName(outlier.memberId)}
                color={colorForMember(members, outlier.memberId)}
                size={28}
              />
              <p className="text-[13px] leading-snug text-muted">
                <span className="font-semibold text-text">{memberName(outlier.memberId)}</span>{' '}
                broke away, scoring {labelFor(outlier.category)}{' '}
                <span className="tabular font-mono text-gold">{outlier.score}</span> against the
                group's <span className="tabular font-mono">{formatScore(outlier.mean)}</span>
              </p>
            </div>
          )}
          {/* the debrief: the reveal is the trigger, the thread is the room */}
          {onDiscuss && session.titleTmdbId !== null && (
            <button
              type="button"
              onClick={() =>
                onDiscuss(
                  session.titleTmdbId!,
                  session.mediaType,
                  discussSeedFor(clash.category, labelFor(clash.category)),
                  session.titlePart,
                )
              }
              className="mt-4 flex items-center gap-2 rounded-full border border-teal/40 bg-teal/10 px-4 py-2 text-[13px] font-semibold text-teal transition-colors hover:bg-teal/20"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.3 8.9 8.9 0 0 1-3.2-.6L3 21l1.9-5.6a8 8 0 0 1-1.4-4A8.4 8.4 0 0 1 12 3.2a8.4 8.4 0 0 1 9 8.3Z" />
              </svg>
              Talk it out
            </button>
          )}
        </section>
      )}

      {/* ---- The games: the fight over the split, then the best take. Both
           open per member exactly when the scores do (server-side). ---- */}
      <RoundGames
        sessionId={session.id}
        members={members}
        userId={userId}
        refreshKey={gamesKey}
        onSettled={onGamesSettled}
      />

      {/* ---- In one sentence: everyone's blind takeaway, dropped together.
           Two 8s can hide opposite readings; this is where that shows. ---- */}
      {oneLiners.length > 0 && (
        <section className="mp-rise mt-7" style={{ animationDelay: '120ms' }}>
          <div className="mb-3 px-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
              In one sentence
            </p>
          </div>
          <div className="mp-card rounded-[26px] px-5 py-2">
            {oneLiners.map((q, i) => (
              <div
                key={q.memberId}
                className={`flex items-start gap-3 py-3.5 ${i > 0 ? 'border-t border-line/50' : ''}`}
              >
                <Avatar
                  avatarKey={members.find((m) => m.userId === q.memberId)?.avatarKey}
                  displayName={memberName(q.memberId)}
                  color={colorForMember(members, q.memberId)}
                  size={28}
                />
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                    {memberName(q.memberId)}
                  </p>
                  <p className="mt-0.5 text-[14px] leading-snug">&ldquo;{q.line}&rdquo;</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ---- how the math works (staged walkthrough) ---- */}
      <MashMath
        rubric={rubric}
        scorecards={locked}
        userId={userId}
        memberName={memberName}
        mashed={result.mashed}
      />

      {/* ---- Category dot plot: every member's score, per category ---- */}
      <section className="mp-rise mt-7" style={{ animationDelay: '160ms' }}>
        <div className="mb-3 flex items-baseline justify-between px-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            Category breakdown
          </p>
          <p className="font-mono text-[10px] text-muted">1 – 10</p>
        </div>
        <div className="mp-card rounded-[26px] px-4 pb-1 pt-1">
          <ul>
            {categories.map((c, i) => (
              <li
                key={c.id}
                className={`flex items-center gap-3 py-3.5 ${i > 0 ? 'border-t border-line/50' : ''}`}
              >
                <div className="w-[96px] shrink-0">
                  <p className="text-[13px] font-medium leading-tight">{c.label}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-muted">
                    weight {c.weightPct}%
                    {c.dots.length < locked.length ? ` (${c.dots.length}/${locked.length})` : ''}
                  </p>
                </div>
                <div className="relative h-5 flex-1">
                  <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-line/50" />
                  <span
                    className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-line/80"
                    style={{ left: `${pct(c.min)}%`, width: `${pct(c.max) - pct(c.min)}%` }}
                  />
                  {c.dots.map((d) => (
                    <span
                      key={d.memberId}
                      title={memberName(d.memberId)}
                      className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                        d.memberId === userId
                          ? 'h-[9px] w-[9px] ring-1 ring-text/70'
                          : 'h-[7px] w-[7px]'
                      }`}
                      style={{
                        left: `${pct(d.score)}%`,
                        backgroundColor: colorForMember(members, d.memberId),
                      }}
                    />
                  ))}
                  <span
                    className="absolute top-1/2 h-3.5 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-teal"
                    style={{ left: `${pct(c.mean)}%` }}
                  />
                </div>
                <span
                  className="tabular w-8 shrink-0 text-right font-mono text-[13px] font-semibold"
                  style={{ color: scoreColor(c.mean) }}
                >
                  {c.mean.toFixed(1)}
                </span>
              </li>
            ))}
          </ul>
          {/* who's which color: every locked member, leaderboard order */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line/50 px-1 pb-3 pt-3 font-mono text-[10px] text-muted">
            {leaderboard.map((m) => (
              <span key={m.memberId} className="flex min-w-0 items-center gap-1.5">
                <span
                  className={`h-[7px] w-[7px] shrink-0 rounded-full ${
                    m.memberId === userId ? 'ring-1 ring-text/70' : ''
                  }`}
                  style={{ backgroundColor: colorForMember(members, m.memberId) }}
                />
                <span className="truncate">{memberName(m.memberId)}</span>
              </span>
            ))}
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-[3px] rounded-full bg-teal" /> group mean
            </span>
          </div>
        </div>
      </section>

      {/* ---- the rubric grew: fill in just the gap. A chore, so it waits
           under the result instead of between the score and the headline. ---- */}
      {myCard && missingKeys.length > 0 && (
        <section className="mp-rise mp-card mt-7 rounded-[26px] p-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-teal">
            The rubric grew
          </p>
          <p className="mt-1.5 text-[13px] leading-snug text-muted">
            New categor{missingKeys.length === 1 ? 'y' : 'ies'} since this reveal. Add your
            take and the Mashed updates; scores already locked never change.
          </p>
          {missingKeys.map((key) => {
            return (
              <div key={key} className="mt-3 border-t border-line/40 pt-3">
                <ScoreSliderRow
                  label={labelForAny(key)}
                  value={backfillValues[key] ?? 5}
                  disabled={backfillBusy !== null}
                  onChange={(v) => setBackfillValues((prev) => ({ ...prev, [key]: v }))}
                />
                {/* The score is permanent, so one tap must not commit the
                    slider's resting 5: it waits for a score they chose. */}
                <button
                  type="button"
                  disabled={backfillBusy !== null || backfillValues[key] === undefined}
                  onClick={() => void handleBackfill(session.id, key)}
                  className="mt-1.5 w-full rounded-full border border-teal/40 bg-teal/10 py-2 text-[12px] font-semibold text-teal transition-colors hover:bg-teal/20 disabled:opacity-50"
                >
                  {backfillBusy === key
                    ? 'Saving…'
                    : backfillValues[key] === undefined
                      ? 'Slide to score'
                      : `Add my ${labelForAny(key)} score`}
                </button>
              </div>
            )
          })}
          {actionError && (
            <p role="alert" className="mt-2 text-[13px] leading-snug text-coral">
              {actionError}
            </p>
          )}
        </section>
      )}

      {/* ---- Next round ---- */}
      <section className="mp-rise mt-6 text-center" style={{ animationDelay: '220ms' }}>
        {/* Re-rating replaces this reveal with a fresh blind card for
            EVERYONE, so it asks first — the same operation already names its
            cost before the CTA in GroupInviteSheet. */}
        {confirmRerate ? (
          <div className="mx-auto max-w-[360px] rounded-2xl border border-gold/40 bg-gold/5 p-4 text-left">
            <p className="text-[13px] font-semibold leading-snug text-gold">
              Score {session.titleName} again?
            </p>
            <p className="mt-1.5 text-[12px] leading-snug text-muted">
              Everyone gets a fresh blind card and this reveal moves into the
              log as an earlier round.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmRerate(false)}
                className="flex-1 rounded-full border border-line py-2 text-[12px] font-semibold text-muted transition-colors hover:text-text"
              >
                Not now
              </button>
              <button
                type="button"
                onClick={() => void handleRerate(session)}
                disabled={rerateBusy}
                className="flex-1 rounded-full border border-gold/50 bg-gold/10 py-2 text-[12px] font-semibold text-gold disabled:opacity-50"
              >
                {rerateBusy ? 'Starting…' : 'Start it'}
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* The way forward leads; sharing and re-rating are the quiet
                pair under it, one height. */}
            {startNext}
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-line text-[12px] font-semibold text-muted transition-colors hover:text-text active:bg-surface-2"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M12 16V4m0 0L8 8m4-4 4 4" />
                  <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
                </svg>
                Share
              </button>
              <button
                type="button"
                onClick={() => setConfirmRerate(true)}
                disabled={rerateBusy}
                className="min-h-11 flex-1 rounded-full border border-line text-[12px] font-semibold text-muted transition-colors hover:text-text active:bg-surface-2 disabled:opacity-50"
              >
                Rate it again
              </button>
            </div>
          </>
        )}
        {rerateError && (
          <p role="alert" className="mt-2 text-[12px] leading-snug text-coral">
            {rerateError}
          </p>
        )}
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
            mashed: result.mashed,
            spread: result.spread,
            raters: result.lockedCount,
            headline: headline ? headlineText(headline) : null,
          }}
          onClose={() => setShareOpen(false)}
        />
      )}
    </>
  )
}
