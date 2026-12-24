import { useEffect, useState } from 'react'
import {
  blockUserRpc,
  fetchFollowState,
  fetchFollowingFeed,
  fetchMyAvatarKey,
  fetchMyBlocks,
  fetchNightsWith,
  fetchPublicProfile,
  followUser,
  unblockUser,
  unfollowUser,
} from '../lib/api'
import type { FeedRating, FollowState, NightTogether, PublicProfile, ScoredTitle } from '../lib/api'
import { colorForUser } from '../lib/palette'
import type { OpenTitle } from '../lib/urlState'
import { Avatar } from '../components/avatars'
import { BlockThem } from '../components/BlockThem'
import { FilmScale } from '../components/FilmScale'
import { FitTitle } from '../components/FitTitle'
import { LoadingCards } from '../components/Moments'
import { PlaylistCard } from '../components/PlaylistCard'
import { YouTwo } from '../components/YouTwo'
import { BackButton, CheckIcon, CtaButton, GroupMark, Problem, SectionTitle } from '../components/ui'

/** As far back as the feed goes in one read. */
const RATINGS = 100

interface PublicProfileScreenProps {
  /** The person being viewed. */
  userId: string
  viewerId: string
  viewerName: string
  onOpenPlaylist: (playlistId: string) => void
  /** Open a title from their shared ratings. */
  onOpenTitle: OpenTitle
  onOpenNight: (groupId: string, sessionId: string) => void
  onBack: () => void
}

const toScored = (ratings: FeedRating[]): ScoredTitle[] =>
  ratings.flatMap(({ titleName: name, ratedAt: at, score, ...r }) => (score === null ? [] : [{ ...r, name, at, score }]))

/**
 * Someone else: how close the two of you are, over the nights you both scored,
 * then only what they chose to show. Their solo ratings appear to people who
 * follow them, and only if they share them (20261002140000).
 */
export function PublicProfileScreen({ userId, viewerId, viewerName, onOpenPlaylist, onOpenTitle, onOpenNight, onBack }: PublicProfileScreenProps) {
  const [profile, setProfile] = useState<PublicProfile | null | undefined>(undefined)
  const [profileFailed, setProfileFailed] = useState(false)
  const [profileTry, setProfileTry] = useState(0)
  const [follow, setFollow] = useState<FollowState | null>(null)
  // A follow state that failed to load is not "nothing to show": it gets a
  // retry where the button would have been.
  const [followFailed, setFollowFailed] = useState(false)
  /** Bumped by "Try again" to re-read the follow state. */
  const [followTry, setFollowTry] = useState(0)
  const [ratings, setRatings] = useState<ScoredTitle[]>([])
  const [followBusy, setFollowBusy] = useState(false)
  const [error, setError] = useState(false)
  const [nights, setNights] = useState<NightTogether[]>([])
  const [nightsFailed, setNightsFailed] = useState(false)
  const [nightsTry, setNightsTry] = useState(0)
  const [myAvatar, setMyAvatar] = useState<string | null>(null)
  /** Null until it is known: the page never offers a block you already made. */
  const [blocked, setBlocked] = useState<boolean | null>(null)
  // Following takes someone else to follow: your own page has no such part.
  const canFollow = viewerId !== userId

  useEffect(() => {
    let cancelled = false
    setProfile(undefined)
    setProfileFailed(false)
    fetchPublicProfile(userId)
      .then((p) => !cancelled && setProfile(p))
      .catch(() => !cancelled && setProfileFailed(true))
    return () => {
      cancelled = true
    }
  }, [userId, profileTry])

  // Its own effect, so "Try again" re-reads the follow state without
  // reloading the profile above it.
  useEffect(() => {
    let cancelled = false
    setFollow(null)
    setFollowFailed(false)
    setRatings([])
    if (!canFollow) return
    fetchFollowState(userId)
      .then((s) => {
        if (cancelled) return
        setFollow(s)
        if (s.following && s.sharesRatings) {
          void fetchFollowingFeed(RATINGS, userId)
            .then((r) => !cancelled && setRatings(toScored(r)))
            .catch(() => {})
        }
      })
      .catch(() => !cancelled && setFollowFailed(true))
    return () => {
      cancelled = true
    }
  }, [userId, canFollow, followTry])

  useEffect(() => {
    let cancelled = false
    setNights([])
    setNightsFailed(false)
    if (!canFollow) return
    void fetchMyAvatarKey(viewerId)
      .then((key) => !cancelled && setMyAvatar(key))
      .catch(() => {})
    fetchNightsWith(viewerId, userId)
      .then((n) => !cancelled && setNights(n))
      .catch(() => !cancelled && setNightsFailed(true))
    return () => {
      cancelled = true
    }
  }, [userId, viewerId, canFollow, nightsTry])

  useEffect(() => {
    let cancelled = false
    setBlocked(null)
    if (!canFollow) return
    fetchMyBlocks()
      .then((list) => !cancelled && setBlocked(list.some((b) => b.userId === userId)))
      // then only blocking is offered, and blocking twice does no harm
      .catch(() => !cancelled && setBlocked(false))
    return () => {
      cancelled = true
    }
  }, [userId, canFollow])

  async function changeBlock(block: boolean) {
    await (block ? blockUserRpc(userId) : unblockUser(userId))
    setBlocked(block)
    // what a block hid, and whether you still follow, is the server's to say
    if (!block) setFollowTry((n) => n + 1)
  }

  async function toggleFollow() {
    if (!follow || followBusy) return
    setFollowBusy(true)
    setError(false)
    try {
      if (follow.following) {
        await unfollowUser(userId)
        setFollow({ ...follow, following: false })
        setRatings([])
      } else {
        await followUser(userId)
        setFollow({ ...follow, following: true })
        if (follow.sharesRatings) setRatings(toScored(await fetchFollowingFeed(RATINGS, userId)))
      }
    } catch {
      setError(true)
    } finally {
      setFollowBusy(false)
    }
  }

  const name = profile?.displayName ?? ''
  const quiet =
    profile && profile.groups.length === 0 && profile.playlists.length === 0 && ratings.length === 0 && nights.length === 0 && !nightsFailed
  return (
    <div className="px-5 pb-12">
      <header className="pt-safe">
        <BackButton onClick={onBack} />
      </header>

      {profileFailed ? (
        <Problem className="bleed-x mt-4" onRetry={() => setProfileTry((n) => n + 1)}>
          This page could not load.
        </Problem>
      ) : profile === undefined ? (
        <LoadingCards />
      ) : profile === null ? (
        <>
          <h1 className="t-h1 mt-2">Nobody here.</h1>
          <p className="t-body mt-2 text-muted">This account is gone.</p>
        </>
      ) : (
        <div className="mp-rise flex flex-col gap-12 pt-2">
          <div>
            <Avatar avatarKey={profile.avatarKey} displayName={name} color={colorForUser(userId)} size={136} />
            <FitTitle maxSize={132} className="mt-4">
              {name}
            </FitTitle>
            {!canFollow && <p className="t-body mt-5 text-muted">This is your page the way other people see it.</p>}
            {canFollow && !blocked && followFailed && (
              <Problem className="bleed-x mt-6" onRetry={() => setFollowTry((n) => n + 1)}>
                Following could not load.
              </Problem>
            )}
            {canFollow && !blocked && follow && (
              <div className="mt-6">
                <CtaButton bleed tone={follow.following ? 'quiet' : 'main'} disabled={followBusy} onClick={() => void toggleFollow()}>
                  {followBusy ? 'One moment…' : follow.following ? 'Following' : `Follow ${name}`}
                  {follow.following && !followBusy && <CheckIcon />}
                </CtaButton>
                {error && <Problem className="bleed-x mt-0.5">That did not go through. Try again.</Problem>}
                <p className="t-body mt-3 text-muted">
                  {!follow.sharesRatings
                    ? `${name} keeps what they score alone private. If that changes, their followers see it here and on Home.`
                    : follow.following
                      ? `What ${name} scores alone shows up here and on Home.`
                      : `Follow to see what ${name} scores alone, here and on Home.`}
                </p>
              </div>
            )}
          </div>

          {nightsFailed && (
            <Problem className="bleed-x" onRetry={() => setNightsTry((n) => n + 1)}>
              Your nights together could not load.
            </Problem>
          )}
          {nights.length > 0 && (
            <YouTwo
              nights={nights}
              me={{ userId: viewerId, name: viewerName, avatarKey: myAvatar, color: colorForUser(viewerId) }}
              them={{ userId, name, avatarKey: profile.avatarKey, color: colorForUser(userId) }}
              onOpenNight={onOpenNight}
            />
          )}

          {ratings.length > 0 && !blocked && <FilmScale films={ratings} who={name} onlyLatest={ratings.length >= RATINGS} onOpenTitle={onOpenTitle} />}

          {profile.playlists.length > 0 && (
            <section>
              <SectionTitle>{name}'s lists</SectionTitle>
              <ul className="bleed-x flex flex-col gap-0.5">
                {profile.playlists.map((p) => (
                  <li key={p.id}>
                    <PlaylistCard name={p.name} itemCount={p.itemCount} posters={p.posters} description={p.description} onOpen={() => onOpenPlaylist(p.id)} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {profile.groups.length > 0 && (
            <section>
              <SectionTitle>{name}'s groups</SectionTitle>
              <ul className="bleed-x flex flex-col gap-0.5">
                {profile.groups.map((g) => (
                  <li key={g.id} className="flex items-center gap-4 bg-surface pr-5">
                    <GroupMark groupId={g.id} name={g.name} size={64} />
                    <span className="t-row min-w-0 flex-1 break-words py-2">{g.name}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {quiet && <p className="t-body text-muted">{canFollow ? `${name} has not put any lists or groups on their page.` : 'No lists or groups show on it yet.'}</p>}

          {canFollow && blocked !== null && <BlockThem name={name} blocked={blocked} onChange={changeBlock} />}
        </div>
      )}
    </div>
  )
}
