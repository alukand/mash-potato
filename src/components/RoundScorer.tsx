import { useCallback, useEffect, useRef, useState } from 'react'
import { memberWeightedScore } from '../lib/scoring'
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
  respondToSession,
  revealSession,
  saveMyGenreRubric,
  saveMyScore,
  saveRoundTake,
} from '../lib/api'
import type { GroupInfo, GroupRubricRow, MemberInfo, SessionInfo, SessionRubricEntry } from '../lib/api'
import { splitRubricForMember } from '../lib/rubricCatalog'
import { weightsFromRubric } from '../lib/mapping'
import { participation } from '../lib/rsvp'
import { clearScoreDraft, readScoreDraft, writeScoreDraft } from '../lib/scoreDraft'
import { listNames as namesOf, timeLeft } from '../lib/nightWords'
import { Ask } from './Ask'
import { Action, CheckIcon, Chevron, CtaButton, ExtraCategoryChips, LockIcon, Problem, fieldClass } from './ui'
import { LockBand, OneSentence, ScoringTop } from './ScoringParts'
import { Mascot } from './Mascot'
import { Who } from './Who'
import { ScoreRows } from './ScoreRows'
import { unscored, withScore } from '../lib/scoreCard'
import { RoundLines } from './RoundLines'
import { markKey } from '../lib/yardstick'
import { CategoryLegend } from './CategoryLegend'
import { LoadingCards } from './Moments'
import { refreshRewards } from '../lib/rewardsStore'
import { TAKE_MAX } from '../lib/roundGames'
import { HouseRulesSheet } from './HouseRulesSheet'
import { GenrePrompt } from './GenrePrompt'
import { GenreRubricSheet } from './GenreRubricSheet'
import { genreDef, needsGenrePrompt, roundRowsFor } from '../lib/genres'
import type { GenreKey } from '../lib/genres'
import { saidWhy } from '../lib/saidWhy'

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
  onBack: () => void
}

/** Where an error shows: by the control that raised it. */
type ErrorSpot = 'load' | 'invite' | 'genre' | 'reveal' | 'card'

/** Two names, then a count. */
const listNames = (names: string[]) => namesOf(names, 2)

/** Out of date the moment they lock again, so it stops showing then. */
const WAITING_NOTE = 'Not everyone is in after all. Waiting on them again.'

// Keyed by round: a different round is a different card, so nothing of the
// last one (sliders, lock, errors) can sit under the new title while it loads.
export function RoundScorer(props: RoundScorerProps) {
  return <BlindCard key={props.session.id} {...props} />
}

// The live blind round: RSVP, sliders, one-liner (or, in a blind-takes round,
// the take), lock, and the Reveal CTA.
// Scores are real member_scores rows written through RLS; lock STATUS of
// others comes from the session_lock_status helper (flags only).
function BlindCard({ session, group, members, userId, onChanged, onRosterStale, onBack }: RoundScorerProps) {
  // Normie groups share one rubric, so nothing is an opt-in extra there.
  const isCasual = group.tasteMode === 'casual'
  // SessionPanel refetches the round on every realtime ping about ANY round
  // in the group and hands down a new object each time. Nothing here keys off
  // that identity (it used to re-run the loader and snap a card in progress
  // back to 5s), so the loader reads the snapshot by value.
  const rubricKey = JSON.stringify(session.rubric ?? [])
  // Only what the viewer has actually scored. A row nobody touched is missing
  // here, never a 5, and the card cannot lock while one is.
  const [scores, setScores] = useState<CategoryScores>({})
  /** Opt-in extras switched on this visit, scored or not. */
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set())
  const [locked, setLocked] = useState(false)
  const [reviewLocked, setReviewLocked] = useState(false)
  const lockConfirmation = useRef<HTMLHeadingElement>(null)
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
  /** What is being saved. Everything waits for it, and only its own button says so. */
  const [doing, setDoing] = useState<'lock' | 'unlock' | 'answer' | 'reveal' | 'cancel' | null>(null)
  const busy = doing !== null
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
      const seed = {
        scores: { ...mine?.scores } as CategoryScores,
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
        setError({ at: 'load', text: saidWhy(err, 'Your card could not load.') })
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
    setDoing('lock')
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
      // the card is gone from under your thumb: start the wait at its top
      window.scrollTo(0, 0)
      const locks = await fetchLockStatus(session.id)
      roomSeq.current++
      setLockStatus(locks)
    } catch (err) {
      setError({ at: 'card', text: saidWhy(err, 'Your card did not lock. Everything you set is still here.') })
    } finally {
      setDoing(null)
    }
  }

  async function handleUnlock() {
    setDoing('unlock')
    setError(null)
    try {
      // keep the row (you stay "in") but drop the lock so sliders re-open
      await saveMyScore(session.id, userId, scores, false, blindTakes ? null : oneLiner.trim() || null)
      setLocked(false)
      const locks = await fetchLockStatus(session.id)
      roomSeq.current++
      setLockStatus(locks)
    } catch (err) {
      setError({ at: 'card', text: saidWhy(err, 'It did not unlock. Try again.') })
    } finally {
      setDoing(null)
    }
  }

  async function keepStandardGenre(genre: GenreKey) {
    setGenreBusy(true)
    setError(null)
    try {
      await saveMyGenreRubric(userId, genre, null)
      setMyGenreRubrics((prev) => new Map(prev ?? []).set(genre, null))
    } catch (err) {
      setError({ at: 'genre', text: saidWhy(err, 'That did not save. Try again.') })
    } finally {
      setGenreBusy(false)
    }
  }

  // `at`: the invite card, or the lock button for "Sit this one out".
  async function handleRespond(status: 'in' | 'pass', at: ErrorSpot = 'invite') {
    setDoing('answer')
    setError((e) => (e?.at === 'load' ? e : null))
    try {
      await respondToSession(session.id, userId, status)
      const answers = await fetchSessionRsvps(session.id)
      roomSeq.current++
      setRsvps(answers)
      setRsvpsKnown(true)
    } catch (err) {
      setError({ at, text: saidWhy(err, 'Your answer did not save. Try again.') })
    } finally {
      setDoing(null)
    }
  }

  async function handleReveal() {
    setDoing('reveal')
    setError((e) => (e?.at === 'load' ? e : null))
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
      if (refused) {
        // the question named who was missing, and that has changed
        setConfirmReveal(false)
        onRosterStale?.()
      }
      setError({ at: 'reveal', text: refused ? WAITING_NOTE : 'Could not reveal. Try again.' })
      setDoing(null)
      return
    }
    void refreshRewards(userId) // the reveal pays the night's locked cards
    // The panel flips to the Reveal in place. If its reload fails this card
    // stays up, so free its controls rather than sit on "Revealing…".
    await Promise.resolve(onChanged()).catch(() => {})
    setConfirmReveal(false)
    setDoing(null)
  }

  // Call off a round started by mistake. Deletes it and every scorecard on
  // it; realtime carries the delete to everyone else's panel.
  async function handleCancel() {
    setDoing('cancel')
    setError((e) => (e?.at === 'load' ? e : null))
    try {
      await cancelSession(session.id)
      setConfirmCancel(false)
      // the panel falls back to "start a round"; if that reload fails, the
      // card must not stay frozen
      await Promise.resolve(onChanged()).catch(() => {})
      setDoing(null)
    } catch (err) {
      setError({
        at: 'card',
        text: saidWhy(err, 'The round could not be called off. Try again.'),
      })
      setDoing(null)
    }
  }

  const rubric = session.rubric ?? []
  const weights = weightsFromRubric(rubric)
  // Your rows on this card: your core categories, plus the extras you added.
  const split = splitRubricForMember(rubric, myRows ?? null, isCasual)
  const extraOn = (key: string) => scores[key] !== undefined || added.has(key)
  const entries = [...split.core, ...split.extras.filter((e) => extraOn(e.key))]
  const left = unscored(entries, scores)
  const weighted = Object.keys(scores).length > 0 ? memberWeightedScore(scores, weights) : null
  const titleKey = markKey({
    titleId: session.titleId,
    tmdbId: session.titleTmdbId,
    mediaType: session.mediaType,
    part: session.titlePart,
  })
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
  const waitingNames = listNames((waiting.length > 0 ? waiting : invited).map((m) => m.displayName))
  const [sealedHead, sealedLine] = !rosterReady
    ? ['Sealed.', 'Checking who is in.']
    : onlyCard
      ? ['Sealed.', 'Yours is the only card. Reveal it when you like.']
      : allIn
        ? ['Every card is in.', 'Reveal them when the room is ready.']
        : waiting.length > 0
          ? [`Sealed. Now we wait for ${waitingNames}.`, `Nobody sees a score until the Reveal.${hostCall}`]
          : [
              `Sealed. Now we wait for ${waitingNames}.`,
              `No answer to the invite yet.${isHost && !revealQuorum ? ' The Reveal needs a second card.' : hostCall}`,
            ]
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
        <CtaButton bleed arrow onClick={() => void handleReveal()} disabled={busy} className="mt-6">
          {doing === 'reveal' ? 'Revealing…' : 'Reveal the scores'}
        </CtaButton>
      )}
      {canReveal &&
        !allIn &&
        // Going without someone is the one reveal that costs anything, so it
        // is the one that asks first, and it names them.
        (confirmReveal ? (
          <div className="mt-6">
            <Ask
              question={`Reveal without ${withoutNames}?`}
              note="Anyone left out can still score after, blind until they lock in. The round cannot go back to blind."
              tone="main"
              yes="Reveal now"
              no="Wait"
              busy={busy}
              busyLabel={doing === 'reveal' ? 'Revealing…' : 'Reveal now'}
              onYes={() => void handleReveal()}
              onNo={() => setConfirmReveal(false)}
            />
          </div>
        ) : (
          <Action onClick={() => setConfirmReveal(true)} disabled={busy} className="mt-4">
            Reveal without {holdouts.length <= 2 ? withoutNames : 'waiting'}
          </Action>
        ))}
      {revealNote && <Problem className="bleed-x mt-3">{revealNote}</Problem>}
    </>
  )

  const cardProblem = error?.at === 'card' && <Problem className="bleed-x mt-0.5">{error.text}</Problem>
  const lockedList = members.filter((m) => lockedIds.has(m.userId)).map((m) => m.userId)
  const outList = holdouts.map((m) => m.userId)

  return (
    <>
      <ScoringTop
        title={session.titleName}
        tmdbId={session.titleTmdbId}
        mediaType={session.mediaType}
        posterPath={session.posterPath}
        members={members}
        userId={userId}
        running={weighted}
        set={entries.length - left.length}
        total={myRows === undefined ? 0 : entries.length}
        onBack={onBack}
      />

      {/* ---- sealed: the wait, and the Reveal the moment it can happen ---- */}
      {locked && (
        <div className="mp-rise">
          <Mascot className="mt-8 w-[196px]" />
          <h2 ref={lockConfirmation} tabIndex={-1} className="t-h1 mt-5 outline-none" style={{ fontSize: 50 }}>
            {sealedHead}
          </h2>
          <p role="status" className="t-body mt-3">
            {sealedLine}
          </p>
          {revealControls}
          <RoundLines
            sessionId={session.id}
            mediaType={session.mediaType}
            createdAt={session.createdAt}
            members={members}
            userId={userId}
            revealed={false}
          />
          <div className="mt-6">
            <Action onClick={() => void handleUnlock()} disabled={busy} icon={<LockIcon size={22} />}>
              {doing === 'unlock' ? 'Unlocking…' : 'Unlock it and change something'}
            </Action>
            <Action
              expanded={reviewLocked}
              icon={<Chevron open={reviewLocked} />}
              onClick={() => setReviewLocked((open) => !open)}
            >
              {reviewLocked ? 'Hide my card' : 'Look at my card'}
            </Action>
          </div>
          {cardProblem}
        </div>
      )}

      <div hidden={locked && !reviewLocked} className={locked ? 'pb-6' : ''}>
        {/* ---- your rows: your own categories, plus the extras you added ---- */}
        {myRows === undefined ? (
          error?.at === 'load' ? (
            // A first load that failed used to leave the skeleton up for good.
            <Problem
              className="bleed-x"
              onRetry={() => {
                setError(null)
                void load()
              }}
            >
              {error.text}
            </Problem>
          ) : (
            <div className="pt-6">
              <LoadingCards label="Getting your card ready…" />
            </div>
          )
        ) : (
          <>
            <ScoreRows
              entries={entries}
              scores={scores}
              showWeights={!isCasual}
              disabled={locked || busy}
              userId={userId}
              titleKey={titleKey}
              onScore={(key, v) => {
                draftDirty.current = true
                setScores((prev) => withScore(prev, key, v))
              }}
            />

            {/* The words on the card: a blind take (the group votes on the
                best), a pointer to the after-reveal vote, or the one sentence.
                All sealed with the scores, all dropped at the Reveal. */}
            {blindTakes ? (
              <div className="mt-6">
                <label htmlFor="rate-take" className="t-h3 mb-3 block">
                  Your take
                </label>
                <textarea
                  id="rate-take"
                  rows={3}
                  maxLength={TAKE_MAX}
                  value={take}
                  disabled={locked || busy}
                  onChange={(e) => {
                    draftDirty.current = true
                    setTake(e.target.value)
                  }}
                  placeholder="Sealed with your scores. The group votes on the best one after the Reveal."
                  className={`${fieldClass} resize-none`}
                />
                <p className="t-small mt-1.5 text-right text-muted">
                  {take.length}/{TAKE_MAX}
                </p>
              </div>
            ) : session.takesMode === 'after' ? (
              <p className="t-body py-4 text-muted">
                This round has a best-take vote. Write yours once the scores are out.
              </p>
            ) : (
              <OneSentence
                id="rate-one-liner"
                value={oneLiner}
                disabled={locked || busy}
                onChange={(v) => {
                  draftDirty.current = true
                  setOneLiner(v)
                }}
              />
            )}

            <ExtraCategoryChips
              extras={split.extras}
              isOn={extraOn}
              disabled={locked || busy}
              onToggle={(key) => {
                draftDirty.current = true
                const on = extraOn(key)
                setAdded((prev) => {
                  const next = new Set(prev)
                  if (on) next.delete(key)
                  else next.add(key)
                  return next
                })
                if (on) {
                  setScores((prev) => {
                    const next = { ...prev }
                    delete next[key]
                    return next
                  })
                }
              }}
              className="py-7"
            />
          </>
        )}
      </div>

      {!locked && (
        <>
          {cardProblem}
          {myRows !== undefined && (
            <LockBand left={left} disabled={busy} onLock={() => void handleLockIn()}>
              {doing === 'lock' ? 'Locking…' : 'Lock it in'}
            </LockBand>
          )}

          {/* ---- Everything that is not a score waits under the lock. ---- */}
          <div className="pt-8">
            {lastCard && <p className="t-h3 mb-3">Yours is the last card.</p>}
            <Who ids={lockedList} members={members} userId={userId} locked />
            {members.length > 1 && !lastCard && (
              <Who ids={outList} members={members} userId={userId} locked={false} className={lockedList.length > 0 ? 'mt-2' : ''} />
            )}

            {/* A host with no locked card (sat it out, or has not scored yet)
                can still drop the scores. Without this the room read "the
                Reveal is Ana's call" while Ana had nothing to tap. */}
            {canReveal && (
              <section className={allIn ? 'mt-8' : 'mt-4'}>
                {allIn && (
                  <>
                    <h3 className="t-h3">Every card is in.</h3>
                    <p className="t-body mt-1.5 text-muted">You sat this one out. The scores are yours to drop.</p>
                  </>
                )}
                {revealControls}
              </section>
            )}

            {/* ---- the invite (scoring is itself a yes) ---- */}
            {showRsvps && myPart === 'invited' && (
              <section className="mt-8">
                <h3 className="t-h3">Not seen it yet?</h3>
                <p className="t-body mb-4 mt-1.5 text-muted">
                  Say you are in and the group waits for you. No answer in {timeLeft(part.windowRemainingMs)} counts as a
                  pass, and you can always score it later.
                </p>
                <div className="bleed-x flex gap-0.5">
                  <CtaButton tone="quiet" disabled={busy} onClick={() => void handleRespond('in')}>
                    I'm in
                  </CtaButton>
                  <CtaButton tone="quiet" disabled={busy} onClick={() => void handleRespond('pass')}>
                    Pass
                  </CtaButton>
                </div>
              </section>
            )}
            {showRsvps && myPart === 'passed' && (
              <p className="t-body mt-6 text-muted">You passed on this one. Score it and you are back in.</p>
            )}
            {inByAnswerOnly && (
              <Action onClick={() => void handleRespond('pass', 'invite')} disabled={busy} icon={null} className="mt-4">
                Sit this one out
              </Action>
            )}
            {error?.at === 'invite' && <Problem className="bleed-x mt-3">{error.text}</Problem>}
          </div>

          {/* ---- the once-per-genre question (never Normies, never mid-lock) ---- */}
          {needsGenrePrompt(session.genre, myGenreRubrics, isCasual) && (
            <div className="mt-8">
              <GenrePrompt
                genre={session.genre}
                where="round"
                busy={genreBusy}
                onKeepStandard={() => session.genre && void keepStandardGenre(session.genre)}
                onMakeOwn={() => setGenreSheet(true)}
              />
              {error?.at === 'genre' && <Problem className="bleed-x mt-3">{error.text}</Problem>}
            </div>
          )}
        </>
      )}
      {genreNote && (
        <p role="status" className="t-body mt-6 flex items-start gap-2.5">
          <CheckIcon /> {genreNote}
        </p>
      )}

      <div className="mt-6">
        <CategoryLegend
          entries={rubric}
          note={session.genre ? `Scored as ${genreDef(session.genre).label}.` : undefined}
        />

        {/* The way out of a mistaken round. Without this the group is stuck:
            no other round can start while one is blind, and the only other
            exit is a reveal, which needs two locked scorecards. */}
        {isHost &&
          (confirmCancel ? (
            <div className="mt-4">
              <Ask
                question="Call off this round?"
                note={`${
                  lockedCount > 0
                    ? `${lockedCount} ${lockedCount === 1 ? 'person has' : 'people have'} already scored. Calling it off throws ${lockedCount === 1 ? 'that card' : 'those cards'} away.`
                    : 'The round disappears for everyone and nothing is kept.'
                } Then anyone can start a different one.`}
                yes="Call it off"
                no="Keep it"
                busy={busy}
                busyLabel={doing === 'cancel' ? 'Calling it off…' : 'Call it off'}
                onYes={() => void handleCancel()}
                onNo={() => setConfirmCancel(false)}
              />
              {cardProblem}
            </div>
          ) : (
            <Action onClick={() => setConfirmCancel(true)} disabled={busy} icon={null}>
              Wrong film? Call off this round
            </Action>
          ))}
      </div>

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
