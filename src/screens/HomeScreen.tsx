import { useCallback, useEffect, useRef, useState } from 'react'
import { formatScore, mashedScore } from '../lib/scoring'
import { weightsFromRubric } from '../lib/mapping'
import {
  fetchAllScorecards,
  fetchBrowse,
  fetchFollowingFeed,
  fetchLatestSession,
  fetchLockStatus,
  fetchMembers,
  fetchMyGlobalRatings,
  fetchMyReviewedTitles,
  fetchMySavedTitles,
  fetchSessionRsvps,
  onSessionChange,
  posterUrl,
  respondToSession,
} from '../lib/api'
import type {
  FeedRating,
  GroupInfo,
  MemberInfo,
  SavedTitle,
  SessionInfo,
  TmdbResult,
} from '../lib/api'
import { FeedList } from '../components/FollowingFeed'
import type { OpenTitle } from '../lib/urlState'
import { participation, formatWindow } from '../lib/rsvp'
import { PosterShelf } from '../components/PosterShelf'
import { Mascot } from '../components/Mascot'
import { LoadingCards } from '../components/Moments'
import { CtaButton, GroupMark } from '../components/ui'
import { DailyTokenStrip } from '../components/Tokens'
import { refreshRewards, useRewards } from '../lib/rewardsStore'
import { tokenCount } from '../lib/rewards'
import type { ProfileSection } from './ProfileScreen'

interface HomeScreenProps {
  groups: GroupInfo[]
  userId: string
  /** Switch to that group and land on the given tab. */
  /** Rounds and reveals both live on the Rate tab now. */
  onOpenGroup: (groupId: string, dest: 'rate') => void
  onOpenTitle: OpenTitle
  /** Jump to Discover. */
  onExplore: () => void
  /** Open the Profile list a stat tile counts. */
  onOpenList: (section: ProfileSection) => void
  /** Open your tokens. */
  onOpenRewards: () => void
  /** The Rate tab: start a round, or create or find a group when there is none. */
  onOpenRate?: () => void
  /** Bumped by the app on resume or a push tap: load again, quietly. */
  refreshTick?: number
}

/** One group's latest activity, hydrated for the dashboard. */
interface GroupPulse {
  group: GroupInfo
  session: SessionInfo | null
  members: MemberInfo[]
  rsvps: { memberId: string; status: 'in' | 'pass' }[]
  lockStatus: { memberId: string; locked: boolean }[]
  /** Mashed score when the latest session is revealed. */
  mashed: number | null
}

async function loadPulse(group: GroupInfo): Promise<GroupPulse> {
  const session = await fetchLatestSession(group.id)
  if (!session) {
    return { group, session, members: [], rsvps: [], lockStatus: [], mashed: null }
  }
  if (session.state === 'blind') {
    const [members, locks, answers] = await Promise.all([
      fetchMembers(group.id),
      fetchLockStatus(session.id),
      fetchSessionRsvps(session.id).catch(() => []),
    ])
    return { group, session, members, rsvps: answers, lockStatus: locks, mashed: null }
  }
  const cards = await fetchAllScorecards(session.id)
  const weights = weightsFromRubric(session.rubric ?? [])
  return {
    group,
    session,
    members: [],
    rsvps: [],
    lockStatus: [],
    mashed: mashedScore(cards, weights),
  }
}

/** A reveal older than this is the log's business, not Home's "latest". */
const RECENT_REVEAL_MS = 30 * 24 * 60 * 60 * 1000

// Home is the cross-group dashboard: every live round (with the RSVP right
// here), the freshest reveals, then somewhere to explore. Group-specific
// depth — the full Reveal, log, rubric — lives on the Group tab.
export function HomeScreen({
  groups,
  userId,
  onOpenGroup,
  onOpenTitle,
  onExplore,
  onOpenList,
  onOpenRewards,
  onOpenRate,
  refreshTick,
}: HomeScreenProps) {
  // Tokens: re-read whenever Home shows, which is how a movie night someone
  // else revealed reaches you (the "+N tokens" moment comes with it).
  const rewards = useRewards(userId)
  useEffect(() => {
    void refreshRewards(userId)
  }, [userId])
  const [pulses, setPulses] = useState<GroupPulse[] | undefined>(undefined)
  const [feed, setFeed] = useState<FeedRating[]>([])
  const [trending, setTrending] = useState<TmdbResult[]>([])
  const [popular, setPopular] = useState<TmdbResult[]>([])
  const [saved, setSaved] = useState<SavedTitle[]>([])
  const [ratedCount, setRatedCount] = useState<number | null>(null)
  const [busyRsvp, setBusyRsvp] = useState<string | null>(null)
  /** The last load failed, in whole or for some groups. */
  const [loadFailed, setLoadFailed] = useState(false)
  /** An RSVP that did not save, shown on the card it belongs to. */
  const [rsvpError, setRsvpError] = useState<string | null>(null)
  const [now] = useState(() => Date.now())
  const loadSeq = useRef(0)

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    // Home fans out over every group: one that fails keeps the card it had,
    // and the others still load.
    const settled = await Promise.all(groups.map((g) => loadPulse(g).catch(() => null)))
    if (seq !== loadSeq.current) return
    const failed = settled.filter((p) => p === null).length
    if (failed > 0 && failed === settled.length) {
      setLoadFailed(true)
      return
    }
    setPulses((prev) =>
      settled.flatMap((p, i) => p ?? prev?.find((old) => old.group.id === groups[i].id) ?? []),
    )
    setLoadFailed(failed > 0)
  }, [groups])

  useEffect(() => {
    void load()
    const unsubscribes = groups.map((g) => onSessionChange(g.id, () => void load()))
    return () => unsubscribes.forEach((u) => u())
  }, [load, groups])

  // Back from the background, or a push was tapped: realtime does not replay
  // what it missed, so read the rounds (and the tokens) again.
  const seenTick = useRef(refreshTick)
  useEffect(() => {
    if (seenTick.current === refreshTick) return
    seenTick.current = refreshTick
    void load()
    void refreshRewards(userId)
  }, [refreshTick, load, userId])

  // What the people you follow chose to share (20261002140000). Your groups'
  // reveals are the section above; this is everyone else you follow.
  useEffect(() => {
    let cancelled = false
    fetchFollowingFeed(8)
      .then((items) => {
        if (!cancelled) setFeed(items)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [userId])

  useEffect(() => {
    let cancelled = false
    fetchBrowse('trending', 'movie')
      .then((r) => !cancelled && setTrending(r))
      .catch(() => {})
    fetchBrowse('popular', 'tv')
      .then((r) => !cancelled && setPopular(r))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  // The overview numbers + your saved list (the "what to watch next" pool).
  useEffect(() => {
    let cancelled = false
    fetchMySavedTitles(userId)
      .then((s) => !cancelled && setSaved(s))
      .catch(() => {})
    Promise.all([
      fetchMyGlobalRatings(userId).catch(() => []),
      fetchMyReviewedTitles(userId).catch(() => []),
    ]).then(([solo, grouped]) => {
      if (cancelled) return
      const ids = new Set<string>([
        ...solo.map((t) => t.titleId),
        ...grouped.map((t) => t.titleId),
      ])
      setRatedCount(ids.size)
    })
    return () => {
      cancelled = true
    }
  }, [userId])

  async function answer(sessionId: string, status: 'in' | 'pass') {
    setBusyRsvp(sessionId)
    setRsvpError(null)
    try {
      await respondToSession(sessionId, userId, status)
      await load()
    } catch {
      setRsvpError(sessionId)
    } finally {
      setBusyRsvp(null)
    }
  }

  if (loadFailed && pulses === undefined) {
    return (
      <div className="mp-rise py-10 text-center">
        <p role="alert" className="text-[13px] leading-snug text-coral">
          Could not load your movie nights. Check your connection and try again.
        </p>
        <button
          type="button"
          onClick={() => {
            setLoadFailed(false)
            void load()
          }}
          className="mt-3 min-h-11 rounded-full border border-line px-5 text-[12px] font-semibold text-muted transition-colors hover:text-text active:bg-surface-2"
        >
          Try again
        </button>
      </div>
    )
  }
  if (pulses === undefined) {
    return <LoadingCards label="Getting your movie nights ready…" />
  }

  const rounds = pulses
    .flatMap(({ group, session, members, rsvps, lockStatus }) => {
      if (!session || session.state !== 'blind') return []
      const part = participation({
        memberIds: members.map((m) => m.userId),
        rsvps,
        scoredMemberIds: lockStatus.map((l) => l.memberId),
        sessionCreatedAt: session.createdAt,
      })
      const mine = part.status.get(userId) ?? 'invited'
      const lockedIds = new Set(lockStatus.filter((l) => l.locked).map((l) => l.memberId))
      const iLocked = lockedIds.has(userId)
      // Every card the round is open to has locked: the Reveal is one tap
      // away for anyone who scored (reveal_session mirrors this).
      const allIn = [...part.inIds, ...part.invitedIds].every((id) => lockedIds.has(id))
      const lockedIn = part.inIds.filter((id) => lockedIds.has(id)).length
      const inviter =
        session.createdBy === userId
          ? 'You'
          : (members.find((m) => m.userId === session.createdBy)?.displayName ?? 'Someone')
      // 0 needs my score, 1 ready to reveal, 2 sealed and waiting, 3 passed
      const rank = iLocked ? (allIn ? 1 : 2) : mine === 'passed' ? 3 : 0
      return [{ group, session, part, mine, iLocked, allIn, lockedIn, inviter, rank }]
    })
    .sort((a, b) => a.rank - b.rank || b.session.createdAt.localeCompare(a.session.createdAt))
  const revealed = pulses
    .filter(
      (p) =>
        p.session?.state === 'revealed' &&
        now - Date.parse(p.session.createdAt) < RECENT_REVEAL_MS,
    )
    .sort((a, b) =>
      (b.session?.createdAt ?? '').localeCompare(a.session?.createdAt ?? ''),
    )
    .slice(0, 5)
  const quiet = rounds.length === 0 && revealed.length === 0

  // The headline says what is true for YOU: it used to promise "the next take
  // is yours" to someone whose card had been sealed for an hour.
  const needMe = rounds.filter((r) => r.rank === 0).length
  const [headline, lede] =
    needMe > 0
      ? [
          'The next take is yours.',
          `${needMe === 1 ? 'A round is' : `${needMe} rounds are`} live. Rate it your way, then see where you land together.`,
        ]
      : rounds.some((r) => r.rank === 1)
        ? ['Everyone is locked in.', 'The cards are sealed and ready. Open the round for the Reveal.']
        : rounds.some((r) => r.rank === 2)
          ? ['Your scores are in.', 'Sealed until the Reveal. Line up the next one while you wait.']
          : ['What’s worth watching?', 'Find your next watch. Bring your own opinion.']

  const tokensOn = rewards?.enabled === true
  const showStats = groups.length > 0 || (ratedCount ?? 0) > 0 || saved.length > 0 || tokensOn

  return (
    <div className="flex flex-col gap-7">
      <header className="mp-view-enter px-1">
        <p className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-gold">Your movie night</p>
        <h1 className="font-display text-[32px] font-semibold leading-[1.05]">{headline}</h1>
        <p className="mt-3 text-[14px] leading-relaxed text-muted">{lede}</p>
        {/* A refresh that failed keeps what was on screen and says so here. */}
        {loadFailed && (
          <p role="status" className="mt-2 flex items-center gap-3 text-[13px] leading-snug text-coral">
            <span>Could not refresh your rounds.</span>
            <button
              type="button"
              onClick={() => void load()}
              className="min-h-11 shrink-0 font-semibold text-text underline decoration-line underline-offset-4"
            >
              Try again
            </button>
          </p>
        )}
      </header>
      {/* today's token, while it's unclaimed */}
      <DailyTokenStrip userId={userId} />
      {/* ---- your numbers at a glance ---- */}
      {showStats && (
        <section aria-label="Your collection" className={`grid ${tokensOn ? 'grid-cols-4' : 'grid-cols-3'} divide-x divide-line/60 rounded-2xl border border-line/60 bg-surface/60 py-1`}>
          {(
            [
              ['groups', groups.length, groups.length === 1 ? 'Group' : 'Groups'],
              ['rated', ratedCount ?? 0, 'Rated'],
              ['saved', saved.length, 'Saved'],
            ] as const
          ).map(([section, n, label]) => (
            // Each number is a count of a list that already exists on Profile,
            // so the number leads to the list. A stat you cannot open is a
            // dead end wearing a badge.
            <button
              key={label}
              type="button"
              onClick={() => onOpenList(section)}
              aria-label={`${n} ${label.toLowerCase()}, open the list`}
              className="rounded-xl px-3 py-3 text-center transition-colors hover:text-teal active:bg-surface-2"
            >
              <p className="tabular font-display text-[24px] font-semibold leading-none">{n}</p>
              <p className="mt-1 font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-muted">
                {label}
              </p>
            </button>
          ))}
          {/* Private, and it opens the ledger behind it like the others. */}
          {tokensOn && rewards && (
            <button
              type="button"
              onClick={onOpenRewards}
              aria-label={`${tokenCount(rewards.balance)}, open your tokens`}
              className="rounded-xl px-3 py-3 text-center transition-colors hover:text-teal active:bg-surface-2"
            >
              <p className="tabular font-display text-[24px] font-semibold leading-none text-gold">{rewards.balance}</p>
              <p className="mt-1 font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-muted">Tokens</p>
            </button>
          )}
        </section>
      )}

      {/* ---- live rounds across every group ---- */}
      {rounds.length > 0 && (
        <section className="mp-rise">
          <p className="mb-3 px-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            Live rounds
          </p>
          <div className="flex flex-col gap-3">
            {rounds.map(({ group, session, part, mine, iLocked, allIn, lockedIn, inviter }) => {
              return (
                <div key={session.id} className="mp-card rounded-[24px] p-5">
                  {/* The poster and title open the round in every state: an
                      invited card used to offer only "I'm in" and "Pass". */}
                  <button
                    type="button"
                    onClick={() => onOpenGroup(group.id, 'rate')}
                    className="group flex w-full items-start gap-3.5 text-left"
                  >
                    <div
                      aria-hidden
                      className="relative grid h-[72px] w-12 shrink-0 place-items-center overflow-hidden rounded-lg font-display text-xl font-semibold text-bg"
                      style={{ backgroundImage: 'linear-gradient(160deg, #E7B24E, #E07A5F)' }}
                    >
                      {session.posterPath ? (
                        <img
                          src={posterUrl(session.posterPath, 'w185')}
                          alt=""
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                      ) : (
                        session.titleName.charAt(0)
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-gold">
                        {inviter} invited {group.name}
                      </p>
                      <p className="mt-1 truncate font-display text-[19px] font-semibold leading-tight transition-colors group-hover:text-teal">
                        {session.titleName}
                      </p>
                      <p className="mt-1 font-mono text-[10px] text-muted">
                        {[
                          // a count of nobody ("0 of 0 locked") says nothing
                          part.inIds.length > 0 ? `${lockedIn} of ${part.inIds.length} locked` : null,
                          part.passedIds.length > 0 ? `${part.passedIds.length} passed` : null,
                          part.invitedIds.length > 0
                            ? `${part.invitedIds.length} invited (closes in ${formatWindow(part.windowRemainingMs)})`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </p>
                    </div>
                  </button>

                  {iLocked && allIn ? (
                    <CtaButton
                      tone="teal"
                      onClick={() => onOpenGroup(group.id, 'rate')}
                      className="mt-3.5 w-full py-2.5 text-[13px]"
                    >
                      Everyone is locked in. Reveal →
                    </CtaButton>
                  ) : iLocked ? (
                    <button type="button" onClick={() => onOpenGroup(group.id, 'rate')} className="mt-3.5 min-h-11 w-full rounded-full border border-teal/30 bg-teal/10 px-3 py-2.5 text-center text-[12px] font-semibold text-teal hover:bg-teal/15">
                      Scores sealed. Open the round →
                    </button>
                  ) : mine === 'invited' ? (
                    <div className="mt-3.5 flex items-center gap-2">
                      <CtaButton
                        tone="teal"
                        disabled={busyRsvp === session.id}
                        onClick={() => void answer(session.id, 'in')}
                        className="flex-1 py-2.5 text-[13px]"
                      >
                        I'm in
                      </CtaButton>
                      <button
                        type="button"
                        disabled={busyRsvp === session.id}
                        onClick={() => void answer(session.id, 'pass')}
                        className="flex-1 rounded-full border border-line py-2.5 text-[13px] font-semibold text-muted transition-colors hover:text-text disabled:opacity-60"
                      >
                        Pass
                      </button>
                    </div>
                  ) : mine === 'passed' ? (
                    <button
                      type="button"
                      onClick={() => onOpenGroup(group.id, 'rate')}
                      className="mt-3.5 w-full rounded-full border border-line py-2.5 text-[12px] font-semibold text-muted transition-colors hover:text-text active:bg-surface-2"
                    >
                      {/* This only navigates; scoring is what un-passes you,
                          so it no longer promises an RSVP change. */}
                      You passed. Open the round →
                    </button>
                  ) : (
                    <CtaButton
                      onClick={() => onOpenGroup(group.id, 'rate')}
                      className="mt-3.5 w-full py-2.5 text-[13px]"
                    >
                      Score it blind →
                    </CtaButton>
                  )}
                  {rsvpError === session.id && (
                    <p role="alert" className="mt-2 text-[12px] leading-snug text-coral">
                      That answer did not save. Try again.
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* ---- freshest reveals ---- */}
      {revealed.length > 0 && (
        <section className="mp-rise" style={{ animationDelay: rounds.length > 0 ? '80ms' : undefined }}>
          <p className="mb-3 px-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            Latest reveals
          </p>
          <div className="mp-card divide-y divide-line/50 overflow-hidden rounded-[22px]">
            {revealed.map(({ group, session, mashed }) => {
              if (!session) return null
              return (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => onOpenGroup(group.id, 'rate')}
                  className="group flex w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-surface-2"
                >
                  {session.posterPath ? (
                    <img
                      src={posterUrl(session.posterPath, 'w92')}
                      alt=""
                      loading="lazy"
                      className="h-14 w-9 shrink-0 rounded-md object-cover transition-transform group-active:scale-95"
                    />
                  ) : (
                    <span
                      aria-hidden
                      className="grid h-14 w-9 shrink-0 place-items-center rounded-md bg-line font-display text-sm font-semibold text-bg"
                    >
                      {session.titleName.charAt(0)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-medium leading-tight transition-colors group-hover:text-teal">
                      {session.titleName}
                    </p>
                    <p className="mt-1 flex items-center gap-1.5 font-mono text-[10px] text-muted">
                      <GroupMark groupId={group.id} name={group.name} size={14} />
                      <span className="truncate">{group.name}</span>
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    {mashed === null ? (
                      <>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="ml-auto text-muted" aria-hidden>
                          <rect x="4" y="10" width="16" height="11" rx="2.5" />
                          <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                        </svg>
                        <p className="font-mono text-[8px] font-bold uppercase tracking-[0.2em] text-muted">
                          Sealed
                        </p>
                      </>
                    ) : (
                      <>
                        <span className="tabular font-display text-[22px] font-semibold leading-none text-teal">
                          {formatScore(mashed)}
                        </span>
                        <p className="font-mono text-[8px] font-bold uppercase tracking-[0.2em] text-teal">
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

      {/* ---- quiet: nudge toward exploring ---- */}
      {quiet && (
        <section className="mp-rise mp-card rounded-[26px] p-7 text-center">
          <Mascot className="mx-auto w-[112px]" />
          <h2 className="mt-4 font-display text-[22px] font-semibold leading-tight">
            Pick the next great debate.
          </h2>
          <p className="mx-auto mt-2 max-w-[280px] text-[13px] leading-snug text-muted">
            Find something worth arguing about: rate it solo, or invite a group and score it
            blind.
          </p>
          <CtaButton onClick={onExplore} className="mt-5 min-h-12 w-full text-[14px]">
            Explore titles
          </CtaButton>
          {onOpenRate && (
            <button
              type="button"
              onClick={onOpenRate}
              className="mt-2.5 min-h-12 w-full rounded-full border border-line text-[14px] font-semibold text-text transition-colors hover:border-teal/50 active:bg-surface-2"
            >
              {groups.length > 0 ? 'Start a round' : 'Create or find a group'}
            </button>
          )}
        </section>
      )}

      {/* ---- what the people you follow rated (only what they chose to share) ---- */}
      {feed.length > 0 && (
        <section className="mp-rise" style={{ animationDelay: '100ms' }}>
          <p className="mb-2.5 px-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            Recently rated by people you follow
          </p>
          <FeedList items={feed} onOpenTitle={onOpenTitle} />
        </section>
      )}

      {/* ---- your saved list: the what-to-watch-next pool ---- */}
      {saved.filter((s) => s.tmdbId !== null).length > 0 && (
        <div className="mp-rise" style={{ animationDelay: '120ms' }}>
          <PosterShelf
            heading="From your list"
            items={saved
              .filter((s) => s.tmdbId !== null)
              .map((s) => ({
                tmdbId: s.tmdbId!,
                name: s.name,
                year: s.year,
                posterPath: s.posterPath,
              }))}
            onPick={(it) => {
              const match =
                saved.find((s) => s.tmdbId === it.tmdbId && s.name === it.name) ??
                saved.find((s) => s.tmdbId === it.tmdbId)
              onOpenTitle(it.tmdbId, match?.mediaType ?? 'movie')
            }}
          />
        </div>
      )}

      {/* ---- exploratory tail ---- */}
      {trending.length > 0 && (
        <div className="mp-rise" style={{ animationDelay: '160ms' }}>
          <PosterShelf
            heading="Trending this week"
            items={trending}
            onPick={(it) => onOpenTitle(it.tmdbId, 'movie')}
          />
        </div>
      )}
      {popular.length > 0 && (
        <div className="mp-rise" style={{ animationDelay: '200ms' }}>
          <PosterShelf
            heading="Popular shows"
            items={popular}
            onPick={(it) => onOpenTitle(it.tmdbId, 'tv')}
          />
          <button
            type="button"
            onClick={onExplore}
            className="mt-2 w-full rounded-full px-4 py-2 text-center font-mono text-[10px] uppercase tracking-[0.14em] text-muted transition-colors hover:text-text"
          >
            More in Discover →
          </button>
        </div>
      )}
    </div>
  )
}
