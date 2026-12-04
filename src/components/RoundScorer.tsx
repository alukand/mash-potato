import { useCallback, useEffect, useRef, useState } from 'react'
import { memberWeightedScore, formatScore } from '../lib/scoring'
import type { CategoryScores } from '../lib/scoring'
import {
  cancelSession,
  fetchGroupRubrics,
  fetchLockStatus,
  fetchMyGenreRubrics,
  fetchMyScore,
  fetchRoundGames,
  fetchSessionRsvps,
  fetchTermsAccepted,
  posterUrl,
  respondToSession,
  revealSession,
  saveMyGenreRubric,
  saveMyScore,
  saveRoundTake,
} from '../lib/api'
import type { GroupInfo, GroupRubricRow, MemberInfo, SessionInfo, SessionRubricEntry } from '../lib/api'
import { splitRubricForMember } from '../lib/rubricCatalog'
import { weightsFromRubric } from '../lib/mapping'
import { participation, formatWindow } from '../lib/rsvp'
import { clearScoreDraft, readScoreDraft, writeScoreDraft } from '../lib/scoreDraft'
import { colorForMember } from '../lib/palette'
import { Avatar } from './avatars'
import { CtaButton, ExtraCategoryChips, ScoreSliderRow, fieldClass } from './ui'
import { CategoryLegend } from './CategoryLegend'
import { LoadingCards, SuccessMark } from './Moments'
import { refreshRewards } from '../lib/rewardsStore'
import { TAKE_MAX } from '../lib/roundGames'
import { HouseRulesSheet } from './HouseRulesSheet'
import { GenrePrompt } from './GenrePrompt'
import { GenreRubricSheet } from './GenreRubricSheet'
import { genreDef, needsGenrePrompt, roundRowsFor } from '../lib/genres'
import type { GenreKey } from '../lib/genres'

interface RoundScorerProps {
  session: SessionInfo
  group: GroupInfo
  members: MemberInfo[]
  userId: string
  /** The reveal fired (or anything else that should refresh the panel). */
  onChanged: () => void | Promise<void>
  /** The server refused a Reveal this screen thought was ready: the member
   *  list here is probably behind (someone joined mid-round). */
  onRosterStale?: () => void
}

/** "Val", "Val and Vic", "Val, Vic and 2 more". */
const listNames = (names: string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : names.length === 2
      ? `${names[0]} and ${names[1]}`
      : `${names[0]}, ${names[1]} and ${names.length - 2} more`

/** Every category of the session's snapshot starts at the midpoint. */
const defaultScores = (rubric: SessionRubricEntry[]): CategoryScores =>
  Object.fromEntries(rubric.map((e) => [e.key, 5]))

/** Where an error shows: by the control that raised it. */
type ErrorSpot = 'load' | 'invite' | 'genre' | 'reveal' | 'card'

/** Out of date the moment they lock again, so it stops showing then. */
const WAITING_NOTE = 'Not everyone is in after all. Waiting on them again.'

// Keyed by round: a different round is a different card, so nothing of the
// last one (sliders, lock, errors) can sit under the new title while it loads.
export function RoundScorer(props: RoundScorerProps) {
  return <RoundCard key={props.session.id} {...props} />
}

// The live blind round: RSVP, sliders, one-liner (or, in a blind-takes round,
// the take), lock, and the Reveal CTA.
// Scores are real member_scores rows written through RLS; lock STATUS of
// others comes from the session_lock_status helper (flags only).
function RoundCard({ session, group, members, userId, onChanged, onRosterStale }: RoundScorerProps) {
  // Normie groups share one rubric, so nothing is an opt-in extra there.
  const isCasual = group.tasteMode === 'casual'
  // SessionPanel refetches the round on every realtime ping about ANY round
  // in the group and hands down a new object each time. Nothing here keys off
  // that identity (it used to re-run the loader and snap a card in progress
  // back to 5s), so the loader reads the snapshot by value.
  const rubricKey = JSON.stringify(session.rubric ?? [])
  const [scores, setScores] = useState<CategoryScores>({})
  const [locked, setLocked] = useState(false)
  const [reviewLocked, setReviewLocked] = useState(false)
  const lockConfirmation = useRef<HTMLDivElement>(null)
  const focusConfirmation = useRef(false)
  useEffect(() => {
    if (locked && focusConfirmation.current) {
      lockConfirmation.current?.focus()
      focusConfirmation.current = false
    }
  }, [locked])
  const [oneLiner, setOneLiner] = useState('')
  // A blind-takes round: your take rides your card, sealed until the reveal.
  const blindTakes = session.takesMode === 'blind'
  const [take, setTake] = useState('')
  const [savedTake, setSavedTake] = useState('')
  const [termsAccepted, setTermsAccepted] = useState<boolean | null>(null)
  const [termsOpen, setTermsOpen] = useState(false)
  // Genre rubrics. The question is asked once per genre; your answer counts
  // from your NEXT round of it, so this card keeps splitting on the rubric
  // you had when the round first loaded here.
  const [myGenreRubrics, setMyGenreRubrics] = useState<Map<GenreKey, GroupRubricRow[] | null> | null>(null)
  const ownAtStart = useRef<{ sessionId: string; rows: GroupRubricRow[] | null } | null>(null)
  // The card's own fields (sliders, one-liner, take) are seeded once per
  // round, pinned the same way. Every later run of the loader refreshes the
  // room and leaves what the viewer is editing alone.
  const seededFor = useRef<string | null>(null)
  // Set by the viewer's own edits, so the untouched seed is never a draft.
  const draftDirty = useRef(false)
  const [genreSheet, setGenreSheet] = useState(false)
  const [genreBusy, setGenreBusy] = useState(false)
  const [genreNote, setGenreNote] = useState<string | null>(null)
  const [lockStatus, setLockStatus] = useState<{ memberId: string; locked: boolean }[]>([])
  const [rsvps, setRsvps] = useState<{ memberId: string; status: 'in' | 'pass' }[]>([])
  // False until one RSVP read has succeeded: an empty list from a failed read
  // makes everyone past the invite window look like they passed, which reads
  // as "everyone is in".
  const [rsvpsKnown, setRsvpsKnown] = useState(false)
  // Bumped by every read of the room that follows an action here, so a poll
  // response still in flight cannot land over newer state.
  const roomSeq = useRef(0)
  // undefined = still loading; the split into core vs opt-in extras waits.
  const [myRows, setMyRows] = useState<GroupRubricRow[] | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ at: ErrorSpot; text: string } | null>(null)
  // Two-step guards for the round's two irreversible actions.
  const [confirmReveal, setConfirmReveal] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)

  const load = useCallback(async () => {
    try {
      const [mine, locks, answers, rubrics, genreRubrics, games, accepted] = await Promise.all([
        fetchMyScore(session.id, userId),
        fetchLockStatus(session.id),
        fetchSessionRsvps(session.id).catch(() => null),
        fetchGroupRubrics(group.id).catch(() => []),
        // null: the read failed. That is "not known", never "never asked".
        fetchMyGenreRubrics(userId).catch(() => null),
        blindTakes ? fetchRoundGames(session.id) : null,
        blindTakes ? fetchTermsAccepted(userId).catch(() => null) : null,
      ])
      if (genreRubrics) {
        setMyGenreRubrics(genreRubrics)
        // Pinned from a real read only: a failed one must not pick the card.
        if (ownAtStart.current?.sessionId !== session.id) {
          ownAtStart.current = {
            sessionId: session.id,
            rows: session.genre ? (genreRubrics.get(session.genre) ?? null) : null,
          }
        }
      }
      // Your categories on this card: your rubric for the round's genre.
      const snapshot = JSON.parse(rubricKey) as SessionRubricEntry[]
      const rows = roundRowsFor({
        usual: rubrics.find((r) => r.userId === userId)?.rows ?? null,
        own: ownAtStart.current?.sessionId === session.id ? ownAtStart.current.rows : null,
        genre: session.genre,
        snapshot,
        casual: isCasual,
      })
      // What the room knows, fresh on every run.
      setMyRows(rows)
      roomSeq.current++
      setLockStatus(locks)
      if (answers) {
        setRsvps(answers)
        setRsvpsKnown(true)
      }
      setLocked(mine?.locked ?? false)
      if (games) {
        setSavedTake(games.myTake?.body ?? '')
        setTermsAccepted(accepted)
      }
      setError((e) => (e?.at === 'load' ? null : e))
      // What the viewer is editing, once.
      if (seededFor.current === session.id) return
      seededFor.current = session.id
      draftDirty.current = false
      // Only YOUR core categories pre-seed at the midpoint; extras join the
      // card when you add them (a drafted extra counts as added).
      const { core } = splitRubricForMember(snapshot, rows, isCasual)
      const seed = {
        scores: { ...defaultScores(core), ...mine?.scores },
        oneLiner: mine?.oneLiner ?? '',
        take: games?.myTake?.body ?? '',
      }
      if (mine?.locked) {
        // A locked card is the whole truth. Anything kept here is older.
        clearScoreDraft(session.id, userId)
      } else {
        // The card this device was holding when the screen went away.
        const draft = readScoreDraft(session.id, userId)
        if (draft) {
          for (const e of snapshot) {
            const drafted = draft.scores[e.key]
            if (typeof drafted === 'number') seed.scores[e.key] = drafted
          }
          if (draft.oneLiner) seed.oneLiner = draft.oneLiner
          if (draft.take) seed.take = draft.take
        }
      }
      setScores(seed.scores)
      setOneLiner(seed.oneLiner)
      setTake(seed.take)
    } catch (err) {
      // A refresh that fails leaves the room as it was, like the poll below.
      // Only a first load has nothing to fall back on.
      if (seededFor.current !== session.id) {
        setError({ at: 'load', text: err instanceof Error ? err.message : 'Load failed' })
      }
    }
  }, [session.id, session.genre, rubricKey, blindTakes, group.id, isCasual, userId])

  useEffect(() => {
    void load()
  }, [load])

  // The card in progress, kept on this device only (lib/scoreDraft.ts), so a
  // tab switch or a reload no longer costs it. Written on the viewer's own
  // edits: never the untouched seed, never a locked card, and never before
  // this round's seed has landed. It leaves the phone only as a locked card.
  useEffect(() => {
    if (locked || !draftDirty.current || seededFor.current !== session.id) return
    writeScoreDraft(session.id, userId, { scores, oneLiner, take })
  }, [session.id, userId, locked, scores, oneLiner, take])

  // The "waiting again" note is about a moment: once the room has been
  // re-read the status line says who it is waiting on.
  useEffect(() => {
    if (error?.at !== 'reveal' || error.text !== WAITING_NOTE) return
    const id = setTimeout(() => setError((e) => (e?.at === 'reveal' ? null : e)), 8000)
    return () => clearTimeout(id)
  }, [error])

  // Keep the room fresh: who has locked and who has answered. Realtime covers
  // the reveal itself, but member_scores and session_rsvps are not published,
  // so this poll is what moves "2/3 locked" and what brings the Reveal button
  // up when the last card lands. It runs whether or not you have locked (it
  // was once gated on `locked`, which froze the counter while you scored),
  // and it rests while the app is in the background.
  useEffect(() => {
    let live = true
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      const seq = ++roomSeq.current
      const current = () => live && seq === roomSeq.current
      fetchLockStatus(session.id)
        .then((locks) => current() && setLockStatus(locks))
        .catch(() => {})
      fetchSessionRsvps(session.id)
        .then((answers) => {
          if (!current()) return
          setRsvps(answers)
          setRsvpsKnown(true)
        })
        .catch(() => {})
    }
    const id = setInterval(refresh, 5000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      live = false
      clearInterval(id)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [session.id])

  async function handleLockIn(termsJustAgreed = false) {
    const body = take.trim()
    // The house rules come first, before anyone's words go anywhere.
    if (blindTakes && body !== '' && termsAccepted === false && !termsJustAgreed) {
      setTermsOpen(true)
      return
    }
    setBusy(true)
    setError(null)
    try {
      // The take first: if it is refused (the wordlist, say), nothing locks.
      if (blindTakes && body !== savedTake) {
        await saveRoundTake(session.id, body)
        setSavedTake(body)
        setTake(body)
      }
      await saveMyScore(session.id, userId, scores, true, blindTakes ? null : oneLiner.trim() || null)
      // The card is on the server now: the draft has done its job.
      clearScoreDraft(session.id, userId)
      draftDirty.current = false
      void refreshRewards(userId) // a card locked after the reveal can earn
      focusConfirmation.current = true
      setLocked(true)
      setReviewLocked(false)
      const locks = await fetchLockStatus(session.id)
      roomSeq.current++
      setLockStatus(locks)
    } catch (err) {
      setError({ at: 'card', text: err instanceof Error ? err.message : 'Could not lock in' })
    } finally {
      setBusy(false)
    }
  }

  async function handleUnlock() {
    setBusy(true)
    setError(null)
    try {
      // keep the row (you stay "in") but drop the lock so sliders re-open
      await saveMyScore(session.id, userId, scores, false, blindTakes ? null : oneLiner.trim() || null)
      setLocked(false)
      const locks = await fetchLockStatus(session.id)
      roomSeq.current++
      setLockStatus(locks)
    } catch (err) {
      setError({ at: 'card', text: err instanceof Error ? err.message : 'Could not unlock' })
    } finally {
      setBusy(false)
    }
  }

  async function keepStandardGenre(genre: GenreKey) {
    setGenreBusy(true)
    setError(null)
    try {
      await saveMyGenreRubric(userId, genre, null)
      setMyGenreRubrics((prev) => new Map(prev ?? []).set(genre, null))
    } catch (err) {
      setError({ at: 'genre', text: err instanceof Error ? err.message : 'Could not save that' })
    } finally {
      setGenreBusy(false)
    }
  }

  // `at`: the invite card, or the lock button for "Sit this one out".
  async function handleRespond(status: 'in' | 'pass', at: ErrorSpot = 'invite') {
    setBusy(true)
    setError((e) => (e?.at === 'load' ? e : null))
    try {
      await respondToSession(session.id, userId, status)
      const answers = await fetchSessionRsvps(session.id)
      roomSeq.current++
      setRsvps(answers)
      setRsvpsKnown(true)
    } catch (err) {
      setError({ at, text: err instanceof Error ? err.message : 'Could not save your answer' })
    } finally {
      setBusy(false)
    }
  }

  async function handleReveal() {
    setBusy(true)
    setError((e) => (e?.at === 'load' ? e : null))
    setConfirmReveal(false)
    try {
      await revealSession(session.id)
    } catch (err) {
      // The room on screen was out of date (someone unlocked inside the poll
      // window, or joined the group mid-round). Bring it current first, then
      // say so in plain words rather than the server's.
      const [locks, answers] = await Promise.all([
        fetchLockStatus(session.id).catch(() => null),
        fetchSessionRsvps(session.id).catch(() => null),
      ])
      roomSeq.current++
      if (locks) setLockStatus(locks)
      if (answers) {
        setRsvps(answers)
        setRsvpsKnown(true)
      }
      const refused = err instanceof Error && err.message.includes('not authorised')
      if (refused) onRosterStale?.()
      setError({ at: 'reveal', text: refused ? WAITING_NOTE : 'Could not reveal. Try again.' })
      setBusy(false)
      return
    }
    void refreshRewards(userId) // the reveal pays the night's locked cards
    // The panel flips to the Reveal in place. If its reload fails this card
    // stays up, so free its controls rather than sit on "Revealing…".
    await Promise.resolve(onChanged()).catch(() => {})
    setBusy(false)
  }

  // Call off a round started by mistake. Deletes it and every scorecard on
  // it; realtime carries the delete to everyone else's panel.
  async function handleCancel() {
    setBusy(true)
    setError((e) => (e?.at === 'load' ? e : null))
    try {
      await cancelSession(session.id)
      setConfirmCancel(false)
      // the panel falls back to "start a round"; if that reload fails, the
      // card must not stay frozen
      await Promise.resolve(onChanged()).catch(() => {})
      setBusy(false)
    } catch (err) {
      setError({
        at: 'card',
        text: err instanceof Error ? err.message : 'Could not call off the round',
      })
      setBusy(false)
    }
  }

  const rubric = session.rubric ?? []
  const weights = weightsFromRubric(rubric)
  const weighted = rubric.length > 0 ? memberWeightedScore(scores, weights) : null
  const lockedIds = new Set(lockStatus.filter((l) => l.locked).map((l) => l.memberId))
  // Every round is an invite: members answer in/pass; unanswered invites
  // expire after 24h; scoring always counts as in. Only solo groups skip it.
  const showRsvps = members.length > 1
  const part = participation({
    memberIds: members.map((m) => m.userId),
    rsvps,
    scoredMemberIds: lockStatus.map((l) => l.memberId),
    sessionCreatedAt: session.createdAt,
  })
  const inIds = new Set(showRsvps ? part.inIds : members.map((m) => m.userId))
  const myPart = showRsvps ? (part.status.get(userId) ?? 'invited') : 'in'
  const waiting = members.filter((m) => inIds.has(m.userId) && !lockedIds.has(m.userId))
  // Owner or whoever started it: the pair that can go WITHOUT people, and the
  // pair that can call the round off.
  const isHost = group.role === 'owner' || session.createdBy === userId
  const lockedCount = lockedIds.size
  // One lock must never drop the reveal on everyone: multi-member groups need
  // a second locked card first (also enforced server-side in reveal_session).
  const eligibleCount = showRsvps ? part.inIds.length + part.invitedIds.length : members.length
  const revealQuorum = lockedIds.size >= Math.min(2, Math.max(eligibleCount, 1))
  // Invited, no answer yet, window still open: the round is open to them too.
  const invited = showRsvps ? members.filter((m) => part.invitedIds.includes(m.userId)) : []
  // Everyone the reveal would go without, by name.
  const holdouts = [...waiting, ...invited]
  // App hands down an empty list while the roster loads, and after a failed
  // fetch. An empty roster has no holdouts, which used to read as "everyone
  // is in" and gave a host a one-tap Reveal while people were still scoring.
  // Until the list holds the viewer, who is in is not known.
  const rosterReady = members.some((m) => m.userId === userId) && (rsvpsKnown || !showRsvps)
  // Every card is in: nobody scoring, no invite still open. From here anyone
  // who locked can drop the scores (reveal_session mirrors this exactly).
  const allIn = rosterReady && holdouts.length === 0
  // The host (owner or starter) can drop the scores with or without a card
  // of their own; anyone else needs a locked card and nobody left to wait for.
  const canReveal = rosterReady && revealQuorum && (isHost || (locked && allIn))
  // Nobody to wait for and no second card either: the viewer's own reveal.
  const onlyCard = allIn && lockedCount === 1
  // Yours is the only card the room is waiting on. Someone who passed is not
  // a holdout, so with everyone else locked this is not true for them.
  const lastCard =
    !locked &&
    holdouts.length > 0 &&
    holdouts.every((m) => m.userId === userId) &&
    members.some((m) => m.userId !== userId && lockedIds.has(m.userId))
  // In by answer only: said "in" (the starter is marked in on their own), no
  // card begun. That answer never expires, so passing is their way to stop
  // the room waiting on them. Scoring later still counts them in.
  const inByAnswerOnly =
    showRsvps &&
    !locked &&
    rsvps.some((r) => r.memberId === userId && r.status === 'in') &&
    !lockStatus.some((l) => l.memberId === userId)
  const hostNames = listNames([
    ...new Set(
      [members.find((m) => m.role === 'owner'), members.find((m) => m.userId === session.createdBy)]
        .filter((m) => m !== undefined)
        .map((m) => m.displayName),
    ),
  ])
  // For everyone who cannot go without the holdouts: who can.
  const hostCall = isHost ? '' : ` Until then the Reveal is ${hostNames || 'the host'}'s call.`
  const sealedLine = !rosterReady
    ? 'Checking who is in.'
    : onlyCard
      ? 'Yours is the only card. Reveal it when you like.'
      : allIn
        ? 'Every card is in. Drop the scores when the room is ready.'
        : waiting.length > 0
          ? `Waiting for ${listNames(waiting.map((m) => m.displayName))} to lock in.${hostCall}`
          : `${listNames(invited.map((m) => m.displayName))} ${invited.length === 1 ? 'has' : 'have'} not answered yet.${
              isHost && !revealQuorum ? ' The Reveal needs a second card.' : hostCall
            }`
  // Shown by the Reveal control.
  const revealNote = error?.at === 'reveal' ? error.text : null
  // Everyone a Reveal now would go without, the viewer as "you".
  const othersOut = holdouts.filter((m) => m.userId !== userId)
  const selfOut = holdouts.length > othersOut.length
  const withoutNames =
    selfOut && othersOut.length === 0
      ? 'your card'
      : listNames([...(selfOut ? ['you'] : []), ...othersOut.map((m) => m.displayName)])
  // The Reveal's own controls: under the sealed card, and for a host with no
  // card of their own (one who sat the round out can still drop the scores).
  const revealControls = (
    <>
      {canReveal && allIn && (
        // Nobody is left out, so there is nothing to confirm: one tap.
        <CtaButton
          tone="teal"
          onClick={() => void handleReveal()}
          disabled={busy}
          className="mt-4 w-full py-3.5 text-[14px]"
        >
          {busy ? 'Revealing…' : 'Reveal the scores'}
        </CtaButton>
      )}
      {canReveal &&
        !allIn &&
        // Going without someone is the one reveal that costs anything, so it
        // is the one that asks first, and it names them.
        (confirmReveal ? (
          <div className="mt-4 border-t border-teal/20 pt-4">
            <p className="text-[13px] font-semibold leading-snug text-teal">
              Reveal without {withoutNames}?
            </p>
            <p className="mt-1.5 text-[12px] leading-snug text-muted">
              Anyone left out can still score after, blind until they lock in. The round
              cannot go back to blind.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmReveal(false)}
                className="min-h-11 flex-1 rounded-full border border-line text-[13px] font-semibold text-muted transition-colors hover:text-text"
              >
                Wait
              </button>
              <CtaButton
                tone="teal"
                onClick={() => void handleReveal()}
                disabled={busy}
                className="min-h-11 flex-1 text-[13px]"
              >
                {busy ? 'Revealing…' : 'Reveal now'}
              </CtaButton>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmReveal(true)}
            disabled={busy}
            className="mt-4 min-h-11 w-full rounded-full border border-teal/40 px-4 text-[13px] font-semibold text-teal transition-colors hover:bg-teal/10 disabled:opacity-60"
          >
            Reveal without {holdouts.length <= 2 ? withoutNames : 'waiting'}
          </button>
        ))}
      {revealNote && (
        <p role="alert" className="mt-3 text-[13px] leading-snug text-coral">
          {revealNote}
        </p>
      )}
    </>
  )

  return (
    <>
      {/* ---- round invite (groups of 3+) ---- */}
      {showRsvps && myPart === 'invited' && !locked && (
        <section className="mp-rise mp-card mb-4 rounded-[26px] border border-teal/20 p-5">
          <p className="text-[14px] font-semibold leading-snug">In for this one?</p>
          <p className="mt-1 text-[13px] leading-snug text-muted">
            {session.titleName}: answers close in {formatWindow(part.windowRemainingMs)}; no
            answer counts as a pass. You can always jump in later.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <CtaButton
              tone="teal"
              disabled={busy}
              onClick={() => void handleRespond('in')}
              className="flex-1 py-2.5 text-[13px]"
            >
              I'm in
            </CtaButton>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRespond('pass')}
              className="flex-1 rounded-full border border-line py-2.5 text-[13px] font-semibold text-muted transition-colors hover:text-text disabled:opacity-60"
            >
              Pass
            </button>
          </div>
          {error?.at === 'invite' && (
            <p role="alert" className="mt-3 text-[13px] leading-snug text-coral">
              {error.text}
            </p>
          )}
        </section>
      )}
      {showRsvps && myPart === 'passed' && !locked && (
        <section className="mp-rise mb-4 rounded-2xl border border-line bg-surface-2 px-4 py-3">
          <p className="text-[13px] leading-snug text-muted">
            You passed on this one. Score it below anytime to jump back in.
          </p>
        </section>
      )}

      {/* ---- Title being scored ---- */}
      <section className="mp-rise mp-card rounded-[26px] p-6">
        <div className="flex items-start gap-4">
          <div
            aria-hidden
            className="relative grid h-[84px] w-14 shrink-0 place-items-center overflow-hidden rounded-xl font-display text-2xl font-semibold text-bg"
            style={{ backgroundImage: 'linear-gradient(160deg, #51C5BE, #3E7CB8)' }}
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
                Now scoring: {session.mediaType === 'movie' ? 'Film' : 'TV'}
                {session.titleYear ? ` ${session.titleYear}` : ''}
              </p>
              <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-gold/30 bg-gold/10 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wide text-gold">
                <span className="h-1.5 w-1.5 rounded-full bg-gold" />
                Blind
              </span>
            </div>
            <h2 className="mt-1.5 font-display text-[27px] font-semibold leading-[1.05]">
              {session.titleName}
            </h2>
            {session.genre && (
              <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                Scored as {genreDef(session.genre).label}
              </p>
            )}
          </div>
        </div>

        <div className="mt-5 flex items-end justify-between border-t border-line/60 pt-4">
          <div>
            <span className="tabular font-display text-[44px] font-semibold leading-none text-gold">
              {formatScore(weighted)}
            </span>
            <p className="mt-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.3em] text-gold">
              Your weighted
            </p>
          </div>
          <div className="mb-1 flex flex-col items-end gap-1.5">
            <div className="flex -space-x-1.5">
              {members
                .filter((m) => lockedIds.has(m.userId))
                .map((m) => (
                  <span
                    key={m.userId}
                    title={m.displayName}
                    className="rounded-full border-2 border-surface"
                  >
                    <Avatar
                      avatarKey={m.avatarKey}
                      displayName={m.displayName}
                      color={colorForMember(members, m.userId)}
                      size={22}
                    />
                  </span>
                ))}
            </div>
            {Math.max(inIds.size, lockedIds.size) > 0 && (
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                {lockedIds.size}/{Math.max(inIds.size, lockedIds.size)} locked
              </p>
            )}
            {showRsvps && (part.passedIds.length > 0 || part.invitedIds.length > 0) && (
              <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-muted">
                {part.passedIds.length > 0 ? `${part.passedIds.length} passed` : ''}
                {part.passedIds.length > 0 && part.invitedIds.length > 0 ? ', ' : ''}
                {part.invitedIds.length > 0 ? `${part.invitedIds.length} invited` : ''}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* ---- sealed: the wait, and the Reveal the moment it can happen. It
           sits right under the title so the round's one big button is never
           below the fold (it used to trail the whole lock section). ---- */}
      {/* A host with no locked card (sat it out, or has not scored yet) can
          still drop the scores. Without this the room read "the Reveal is
          Ana's call" while Ana had nothing to tap. */}
      {!locked && canReveal && (
        <section className="mp-rise mt-3 rounded-[22px] border border-teal/30 bg-teal/10 p-5">
          <h3 className="font-display text-[19px] font-semibold leading-tight text-teal">
            {allIn
              ? 'Every card is in.'
              : `${lockedCount} ${lockedCount === 1 ? 'card is' : 'cards are'} locked.`}
          </h3>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
            {allIn
              ? 'You sat this one out. The scores are yours to drop.'
              : 'The Reveal is your call: score first, or go without the cards still out.'}
          </p>
          {revealControls}
        </section>
      )}

      {locked && (
        <>
          <section className="mp-rise mt-3 rounded-[22px] border border-teal/30 bg-teal/10 p-5">
            <div
              ref={lockConfirmation}
              tabIndex={-1}
              role="status"
              className="flex items-start gap-4 outline-none"
            >
              <SuccessMark />
              <div className="min-w-0">
                <h3 className="font-display text-[22px] font-semibold leading-tight text-teal">
                  {allIn && !onlyCard ? 'Everyone is locked in.' : 'Your scores are sealed.'}
                </h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{sealedLine}</p>
              </div>
            </div>
            {revealControls}
          </section>
          {error?.at === 'card' && (
            <p role="alert" className="mt-3 px-2 text-[13px] leading-snug text-coral">
              {error.text}
            </p>
          )}
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setReviewLocked((open) => !open)}
              aria-expanded={reviewLocked}
              aria-controls="my-locked-scorecard"
              className="min-h-11 rounded-full border border-line px-3 text-[12px] font-semibold text-muted transition-colors hover:text-text"
            >
              {reviewLocked ? 'Hide my scorecard' : 'Review my scorecard'}
            </button>
            <button
              type="button"
              onClick={() => void handleUnlock()}
              disabled={busy}
              className="min-h-11 rounded-full border border-line px-3 text-[12px] font-semibold text-muted transition-colors hover:text-text disabled:opacity-60"
            >
              {busy ? 'Working…' : 'Unlock to change'}
            </button>
          </div>
        </>
      )}
      <div id="my-locked-scorecard" hidden={locked && !reviewLocked}>
      {/* ---- the once-per-genre question (never Normies, never mid-lock) ---- */}
      {!locked && needsGenrePrompt(session.genre, myGenreRubrics, isCasual) && (
        <div className="mp-rise mt-4">
          <GenrePrompt
            genre={session.genre}
            where="round"
            busy={genreBusy}
            onKeepStandard={() => session.genre && void keepStandardGenre(session.genre)}
            onMakeOwn={() => setGenreSheet(true)}
          />
          {error?.at === 'genre' && (
            <p role="alert" className="mt-2 px-2 text-[13px] leading-snug text-coral">
              {error.text}
            </p>
          )}
        </div>
      )}
      {genreNote && (
        <p role="status" className="mp-rise mt-3 px-2 text-[13px] leading-snug text-gold">
          {genreNote}
        </p>
      )}

      {/* ---- The category sliders: your core + the extras you added ---- */}
      <section className="mp-rise mt-4" style={{ animationDelay: '80ms' }}>
        <p className="mb-2 px-1 text-[13px] leading-snug text-muted">
          Score each part for what it's trying to be.
        </p>
        <CategoryLegend entries={rubric} className="mb-3 px-2" />
        {myRows === undefined && error?.at === 'load' ? (
          // A first load that failed used to leave the skeleton up for good.
          <div className="py-6 text-center">
            <p role="alert" className="text-[13px] leading-snug text-coral">
              {error.text}
            </p>
            <button
              type="button"
              onClick={() => {
                setError(null)
                void load()
              }}
              className="mt-3 min-h-11 rounded-full border border-line px-5 text-[12px] font-semibold text-muted transition-colors hover:text-text"
            >
              Try again
            </button>
          </div>
        ) : myRows === undefined ? (
          <LoadingCards label="Loading your rubric…" />
        ) : (
          (() => {
            const { core, extras } = splitRubricForMember(rubric, myRows, isCasual)
            const sliderEntries = [
              ...core,
              ...extras.filter((e) => scores[e.key] !== undefined),
            ]
            // Shares of the card as it stands: a skipped extra's weight is out
            // of the total, the way memberWeightedScore leaves it out.
            const weightTotal = sliderEntries.reduce((sum, e) => sum + e.weight, 0)
            return (
              <>
                <div className="mp-card rounded-[26px] px-5 py-1">
                  {sliderEntries.map((entry, i) => (
                    <ScoreSliderRow
                      key={entry.key}
                      className={`py-4 ${i > 0 ? 'border-t border-line/50' : ''}`}
                      label={entry.label}
                      sub={
                        <p className="mt-0.5 font-mono text-[10px] text-muted">
                          weight{' '}
                          {weightTotal > 0 ? Math.round((entry.weight / weightTotal) * 100) : 0}
                          %
                        </p>
                      }
                      value={scores[entry.key] ?? 5}
                      disabled={locked || busy || myRows === undefined}
                      onChange={(v) => {
                        draftDirty.current = true
                        setScores((prev) => ({ ...prev, [entry.key]: v }))
                      }}
                    />
                  ))}
                </div>
                <ExtraCategoryChips
                  extras={extras}
                  isOn={(key) => scores[key] !== undefined}
                  disabled={locked || busy || myRows === undefined}
                  onToggle={(key) => {
                    draftDirty.current = true
                    setScores((prev) => {
                      if (prev[key] !== undefined) {
                        const next = { ...prev }
                        delete next[key]
                        return next
                      }
                      return { ...prev, [key]: 5 }
                    })
                  }}
                  className="mt-3 px-1"
                />
              </>
            )
          })()
        )}
      </section>

      {/* ---- The words on the card: a blind take (the group votes on the
           best), a pointer to the after-reveal vote, or the one-liner.
           All sealed with the scores, all dropped at the reveal. ---- */}
      {blindTakes ? (
        <section className="mp-rise mt-4" style={{ animationDelay: '120ms' }}>
          <label
            htmlFor="rate-take"
            className="mb-1.5 block px-2 font-mono text-[10px] uppercase tracking-[0.14em] text-gold"
          >
            Your take
          </label>
          <textarea
            id="rate-take"
            rows={3}
            maxLength={TAKE_MAX}
            value={take}
            disabled={locked || busy || myRows === undefined}
            onChange={(e) => {
              draftDirty.current = true
              setTake(e.target.value)
            }}
            placeholder="What's your take? The group votes on the best one after the reveal."
            className={`${fieldClass} resize-none leading-snug disabled:opacity-60`}
          />
          <p className="tabular mt-1 px-2 text-right font-mono text-[10px] text-muted">
            {take.length}/{TAKE_MAX}
          </p>
        </section>
      ) : session.takesMode === 'after' ? (
        <p className="mp-rise mt-4 px-2 text-[13px] leading-snug text-muted" style={{ animationDelay: '120ms' }}>
          This round has a best-take vote. Write yours once the scores are out.
        </p>
      ) : (
        <section className="mp-rise mt-4" style={{ animationDelay: '120ms' }}>
          <label
            htmlFor="rate-one-liner"
            className="mb-1.5 block px-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted"
          >
            Your one-liner
          </label>
          <input
            id="rate-one-liner"
            type="text"
            maxLength={140}
            value={oneLiner}
            disabled={locked || busy || myRows === undefined}
            onChange={(e) => {
              draftDirty.current = true
              setOneLiner(e.target.value)
            }}
            placeholder="In one sentence, what was it about? (optional)"
            className={`${fieldClass} disabled:opacity-60`}
          />
        </section>
      )}
      </div>

      {/* ---- Blind note + lock in (the sealed state lives up top) ---- */}
      {!locked && (
        <section className="mp-rise mt-4" style={{ animationDelay: '160ms' }}>
          <div className="flex items-center gap-2.5 px-2">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-muted" aria-hidden>
              <rect x="4" y="10" width="16" height="11" rx="2.5" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3" />
            </svg>
            <p className="text-[13px] leading-snug text-muted">
              {lastCard
                ? 'Everyone else is locked in. Yours is the last card.'
                : 'Everything on your card stays hidden from the group until the reveal.'}
            </p>
          </div>

          {error?.at === 'card' && (
            <p role="alert" className="mt-3 px-2 text-[13px] leading-snug text-coral">
              {error.text}
            </p>
          )}

          <CtaButton
            onClick={() => void handleLockIn()}
            disabled={busy || Object.keys(scores).length === 0}
            className="mt-4 w-full py-3.5 text-[14px]"
          >
            {busy ? 'Locking…' : 'Lock in your scores'}
          </CtaButton>
          {inByAnswerOnly && (
            <button
              type="button"
              onClick={() => void handleRespond('pass', 'card')}
              disabled={busy}
              className="mt-2 min-h-11 w-full rounded-full border border-line px-4 text-[13px] font-semibold text-muted transition-colors hover:text-text disabled:opacity-60"
            >
              Sit this one out
            </button>
          )}
        </section>
      )}

      {/* The way out of a mistaken round. Without this the group is stuck:
          no other round can start while one is blind, and the only other
          exit is a reveal, which needs two locked scorecards. */}
      {isHost &&
        (confirmCancel ? (
          <div className="mt-3 rounded-2xl border border-coral/30 bg-coral/5 p-4">
            <p className="text-[13px] font-semibold leading-snug text-coral">
              Call off this round?
            </p>
            <p className="mt-1.5 text-[12px] leading-snug text-muted">
              {lockedCount > 0
                ? `${lockedCount} ${lockedCount === 1 ? 'person has' : 'people have'} already scored. Cancelling throws ${lockedCount === 1 ? 'that scorecard' : 'those scorecards'} away.`
                : 'The round disappears for everyone and nothing is kept.'}{' '}
              Then anyone can start a different one.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmCancel(false)}
                className="min-h-11 flex-1 rounded-full border border-line text-[13px] font-semibold text-muted transition-colors hover:text-text"
              >
                Keep it
              </button>
              <button
                type="button"
                onClick={() => void handleCancel()}
                disabled={busy}
                className="min-h-11 flex-1 rounded-full bg-coral/90 text-[13px] font-bold text-bg transition-transform active:scale-[0.98] disabled:opacity-60"
              >
                {busy ? 'Calling it off…' : 'Call it off'}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmCancel(true)}
            disabled={busy}
            className="mt-3 min-h-11 w-full rounded-full px-4 text-[12px] font-semibold text-muted transition-colors hover:text-coral disabled:opacity-50"
          >
            Wrong title? Call off this round
          </button>
        ))}

      {genreSheet && session.genre && (
        <GenreRubricSheet
          userId={userId}
          genre={session.genre}
          initial={myGenreRubrics?.get(session.genre) ?? null}
          note={`This round keeps the rubric it started with. Yours counts from your next ${genreDef(session.genre).label} round.`}
          onSaved={(rows) => {
            const genre = session.genre
            if (genre) {
              setMyGenreRubrics((prev) => new Map(prev ?? []).set(genre, rows))
              setGenreNote(
                rows
                  ? `Saved. Your ${genreDef(genre).label} rubric counts from your next ${genreDef(genre).label} round.`
                  : `You're on the standard ${genreDef(genre).label} rubric.`,
              )
            }
            setGenreSheet(false)
          }}
          onClose={() => setGenreSheet(false)}
        />
      )}

      {termsOpen && (
        <HouseRulesSheet
          onAgreed={() => {
            setTermsAccepted(true)
            setTermsOpen(false)
            void handleLockIn(true)
          }}
          onClose={() => setTermsOpen(false)}
        />
      )}
    </>
  )
}
