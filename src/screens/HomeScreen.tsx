import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchFollowingFeed, onSessionChange } from '../lib/api'
import type { FeedRating, GroupInfo } from '../lib/api'
import { pickActiveGroup, readStoredGroupId } from '../lib/activeGroup'
import { setHouseFilm } from '../lib/ground'
import { houseFilmOf, lastNights, liveRound, loadPulse, nightAt } from '../lib/pulse'
import type { GroupPulse } from '../lib/pulse'
import { refreshRewards } from '../lib/rewardsStore'
import type { OpenTitle } from '../lib/urlState'
import { FeedList } from '../components/FollowingFeed'
import { Mascot } from '../components/Mascot'
import { NextUp } from '../components/NextUp'
import { NightHero } from '../components/NightHero'
import { NightStrip } from '../components/NightStrip'
import { RoundHero } from '../components/RoundHero'
import { DailyTokenStrip } from '../components/Tokens'
import { CtaButton, Problem, SectionTitle } from '../components/ui'

interface HomeScreenProps {
  groups: GroupInfo[]
  userId: string
  /** Open one night: the blind card, or the Reveal. */
  onOpenNight: (groupId: string, sessionId: string) => void
  onOpenTitle: OpenTitle
  onOpenPlaylist: (playlistId: string) => void
  /** Jump to Discover. */
  onExplore: () => void
  /** A group's page with the round picker open. */
  onStartRound: (groupId: string) => void
  /** The Groups tab: create or find one. */
  onOpenGroups: () => void
  /** Bumped by the app on resume or a push tap: load again, quietly. */
  refreshTick?: number
}

/** A reveal older than this is the log's business, not Home's "last night". */
const RECENT_REVEAL_MS = 30 * 24 * 60 * 60 * 1000

// Home answers one question: what does movie night need from me right now? The
// film that answers it fills the top of the screen and gives the app its
// colour; the last nights and the next one follow. Everything else has a tab.
export function HomeScreen({
  groups,
  userId,
  onOpenNight,
  onOpenTitle,
  onOpenPlaylist,
  onExplore,
  onStartRound,
  onOpenGroups,
  refreshTick,
}: HomeScreenProps) {
  // Tokens: re-read whenever Home shows, which is how a movie night someone
  // else revealed reaches you (the "+N tokens" moment comes with it).
  useEffect(() => {
    void refreshRewards(userId)
  }, [userId])
  const [pulses, setPulses] = useState<GroupPulse[] | undefined>(undefined)
  const [feed, setFeed] = useState<FeedRating[]>([])
  /** The last load failed, in whole or for some groups. */
  const [loadFailed, setLoadFailed] = useState(false)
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

  // The film the whole app rests in follows what is on this page.
  useEffect(() => {
    if (pulses) setHouseFilm(houseFilmOf(pulses, userId))
  }, [pulses, userId])

  // What the people you follow chose to share (20261002140000). Your groups'
  // nights are above; this is everyone else you follow.
  useEffect(() => {
    let cancelled = false
    fetchFollowingFeed(6)
      .then((items) => {
        if (!cancelled) setFeed(items)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [userId])

  if (pulses === undefined) {
    return loadFailed ? (
      <div className="pt-safe">
        <h1 className="t-h1 mb-6">Movie night</h1>
        <Problem
          className="bleed-x"
          onRetry={() => {
            setLoadFailed(false)
            void load()
          }}
        >
          Could not load your movie nights. Check your connection.
        </Problem>
      </div>
    ) : (
      <div role="status">
        <span className="sr-only">Getting your movie nights ready</span>
        <div aria-hidden className="bleed-x mp-skeleton" style={{ height: 'calc(428px + env(safe-area-inset-top))' }} />
        <div aria-hidden className="bleed-x mp-skeleton mt-5 h-[116px] opacity-60" />
      </div>
    )
  }

  const rounds = pulses
    .flatMap((p) => liveRound(p, userId) ?? [])
    .sort((a, b) => a.rank - b.rank || b.session.createdAt.localeCompare(a.session.createdAt))
  const nights = lastNights(pulses)
    .filter((n) => now - Date.parse(nightAt(n.session)) < RECENT_REVEAL_MS)
    .slice(0, 5)
  const [lead, ...moreRounds] = rounds
  // With no round open, the last night takes the top of the page.
  const leadNight = lead ? null : (nights[0] ?? null)
  const strips = leadNight ? nights.slice(1) : nights
  const active = pickActiveGroup(groups, readStoredGroupId())
  const nextFor = lead?.group ?? leadNight?.group ?? active
  const many = groups.length > 1

  return (
    <div className="flex flex-col gap-10">
      <div className="mp-view-enter">
        {lead ? (
          <RoundHero
            round={lead}
            userId={userId}
            top
            onOpen={() => onOpenNight(lead.group.id, lead.session.id)}
            onAnswered={load}
          />
        ) : leadNight ? (
          <NightHero
            session={leadNight.session}
            mashed={leadNight.mashed}
            headline={leadNight.headline}
            groupName={leadNight.group.name}
            onOpen={() => onOpenNight(leadNight.group.id, leadNight.session.id)}
          />
        ) : (
          <Opening
            hasGroup={groups.length > 0}
            onStart={() => (active ? onStartRound(active.id) : onOpenGroups())}
            onExplore={onExplore}
          />
        )}
        {/* A refresh that failed keeps what was on screen and says so here. */}
        {loadFailed && (
          <Problem className="bleed-x" onRetry={() => void load()}>
            Some of this may be out of date.
          </Problem>
        )}

        {moreRounds.map((round) => (
          <div key={round.session.id} className="mt-5">
            <RoundHero
              round={round}
              userId={userId}
              onOpen={() => onOpenNight(round.group.id, round.session.id)}
              onAnswered={load}
            />
          </div>
        ))}

        {strips.length > 0 && (
          <div className="bleed-x mt-5 flex flex-col gap-0.5">
            {strips.map(({ group, session, mashed, headline }) => (
              <NightStrip
                key={session.id}
                session={session}
                mashed={mashed}
                headline={headline}
                groupName={many ? group.name : undefined}
                onOpen={() => onOpenNight(group.id, session.id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* today's token, while it is unclaimed */}
      <DailyTokenStrip userId={userId} />

      <div>
        <NextUp
          // another group's list is another shelf: nothing tapped may carry over
          key={nextFor?.id ?? 'none'}
          group={nextFor}
          userId={userId}
          onOpenTitle={onOpenTitle}
          onOpenList={onOpenPlaylist}
        />
        {leadNight && (
          <CtaButton bleed arrow onClick={() => onStartRound(leadNight.group.id)} className="mt-2">
            Start the next round
          </CtaButton>
        )}
      </div>

      {feed.length > 0 && (
        <section>
          <SectionTitle>People you follow</SectionTitle>
          <FeedList items={feed} onOpenTitle={onOpenTitle} />
        </section>
      )}
    </div>
  )
}

/** Nothing on yet: the potato has opinions, and the two ways to give it a film. */
function Opening({ hasGroup, onStart, onExplore }: { hasGroup: boolean; onStart: () => void; onExplore: () => void }) {
  return (
    <section>
      <div className="pt-safe relative flex items-end justify-between gap-2">
        <h1 className="t-h1 relative z-10 pb-6" style={{ fontSize: 58 }}>
          What are we watching?
        </h1>
        <Mascot className="-mb-3 -mr-3 w-[190px] shrink-0" flip />
      </div>
      <CtaButton bleed arrow onClick={onStart}>
        {hasGroup ? 'Start a round' : 'Get a group together'}
      </CtaButton>
      <CtaButton bleed arrow tone="quiet" onClick={onExplore} className="mt-0.5">
        Rate something on your own
      </CtaButton>
    </section>
  )
}
