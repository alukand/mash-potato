import { useCallback, useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import {
  fetchInbox,
  fetchMyGroups,
  fetchMembers,
  onInboxChange,
  fetchOnboarding,
} from './lib/api'
import type { GroupInfo, MemberInfo, OnboardingProgress } from './lib/api'
import {
  pickActiveGroup,
  readStoredGroupId,
  storeGroupId,
  touchRecentGroup,
} from './lib/activeGroup'
import { backWasTaken } from './lib/ownBack'
import { bindPushOpenHandler, enablePush } from './lib/push'
import { pathToState, stateToPath, stackKey } from './lib/urlState'
import type { OpenTitle, StackView } from './lib/urlState'
import { Mascot } from './components/Mascot'
import { StatusStrip } from './components/StatusStrip'
import { Sticker } from './components/Sticker'
import { BottomNav } from './components/BottomNav'
import { FirstRunTour } from './components/FirstRunTour'
import { GuidedSetup } from './components/GuidedSetup'
import { Action, BackButton, Chevron, CtaButton, HEADER_ACTION_ID } from './components/ui'
import { MessagesScreen } from './screens/MessagesScreen'
import { ThreadScreen } from './screens/ThreadScreen'
import type { TabId } from './components/BottomNav'
import { SignedOutShell } from './screens/SignedOutShell'
import { signedOutPage } from './lib/signedOutPage'
import { CreateGroupScreen } from './screens/CreateGroupScreen'
import { HomeScreen } from './screens/HomeScreen'
import { DiscoverScreen } from './screens/DiscoverScreen'
import { GroupScreen } from './screens/GroupScreen'
import { GroupHistoryScreen } from './screens/GroupHistoryScreen'
import { NightScreen } from './screens/NightScreen'
import ModerationScreen from './screens/ModerationScreen'
import { PlaylistScreen } from './screens/PlaylistScreen'
import { ProfileScreen } from './screens/ProfileScreen'
import { PublicProfileScreen } from './screens/PublicProfileScreen'
import { TitleDetailScreen } from './screens/TitleDetailScreen'
import { useFeatureFlag } from './lib/flags'
import { refreshRewards } from './lib/rewardsStore'
import { RewardsScreen } from './screens/RewardsScreen'
import { TokenToast } from './components/Tokens'
import { OpenGroups } from './components/OpenGroups'
import { pruneScoreDrafts } from './lib/scoreDraft'
import { holdScroll } from './lib/scrollRestore'
import { setHouseFilm } from './lib/ground'
import { saidWhy } from './lib/saidWhy'

/** Where you are, at the top of the page. The tab bar says the same words. Home
 *  has no name up there: tonight's film is what it is. */
const TAB_TITLES: Record<Exclude<TabId, 'home'>, string> = {
  discover: 'Discover',
  rate: 'Groups',
  messages: 'Messages',
  profile: 'You',
}

/** One empty list for every "not loaded yet", so effects keyed on it rest. */
const NO_MEMBERS: MemberInfo[] = []

// App shell: auth gate -> group bootstrap -> tabbed app, with a lightweight
// view-stack (no router) so a title's detail page, the profile, or a
// create-group form can open over any tab and pop back.

// `StackView` and `stackKey` moved to lib/urlState.ts, which owns the mapping
// between the view stack and the address bar. One source of truth: a view kind
// that has no URL should fail to compile there, not silently become unlinkable.

// The Rate and Group tabs need a group; before one exists they teach the two
// ways in instead of gating the whole app.
function NoGroupYet({
  headline,
  note,
  userId,
  onCreate,
  onJoined,
}: {
  headline: string
  note: string
  userId: string
  onCreate: () => void
  /** Joined an open group from the finder: refresh the list and land in it. */
  onJoined: (groupId: string) => Promise<void>
}) {
  const [finding, setFinding] = useState(false)
  return (
    <div className="mp-rise">
      {/* movie night with your crew: the thing a group is for */}
      <Sticker name="popcorn" className="mb-5 h-32" />
      <h2 className="t-h2">{headline}</h2>
      <p className="t-body mt-2 text-muted">{note}</p>
      <CtaButton bleed arrow onClick={onCreate} className="mt-6">
        Create a group
      </CtaButton>
      <Action expanded={finding} icon={<Chevron open={finding} />} onClick={() => setFinding((open) => !open)} className="mt-1">
        Find one to join
      </Action>
      {finding ? (
        <div className="mp-rise mt-4">
          <OpenGroups userId={userId} onJoined={onJoined} />
        </div>
      ) : (
        <p className="t-small mt-2 text-muted">
          Joining a friend's private group? Ask them to add you. They can find you by your name.
        </p>
      )}
    </div>
  )
}

// The mascot at about the size the native launch screen shows it (a 560px
// figure on its 2732px image), on that screen's own colour, so launch reads as
// one continuous screen. Always the house teal, whatever film the app is about
// to open in: the phone drew this one before the app existed.
function Splash({ note }: { note?: string }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-[#00424a] text-[#f2f0eb]">
      <div className="mp-rise flex flex-col items-center">
        <Mascot className="w-[176px]" />
        <p className="t-small mt-4 opacity-80">{note ?? 'loading'}</p>
      </div>
    </div>
  )
}

function App() {
  // Where the address says: a link opens what it names, a bare `/` opens Home.
  const [initial] = useState(() => pathToState(window.location.pathname))
  const [tab, setTab] = useState<TabId>(initial.tab)
  // undefined = still resolving; null = signed out / no groups
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [groups, setGroups] = useState<GroupInfo[] | undefined>(undefined)
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null)
  // Members are held WITH the group they belong to: a switch must never show
  // the last group's people (or count their locks) under the new group's name.
  const [memberState, setMemberState] = useState<{ groupId: string | null; list: MemberInfo[] }>({
    groupId: null,
    list: NO_MEMBERS,
  })
  const [stack, setStack] = useState<StackView[]>(initial.stack)
  /** A title page has its solo card open. */
  const [soloCardOpen, setSoloCardOpen] = useState(false)
  /** "Start the next round" tapped on a night: the group's page opens its picker, once. */
  const [startNextIn, setStartNextIn] = useState<string | null>(null)
  /** Unread across every conversation, for the header envelope's dot. */
  const [unreadTotal, setUnreadTotal] = useState(0)
  // First-run tab walkthrough: dims the app, pulses each tab in turn.
  const [tourActive, setTourActive] = useState(false)
  const [tourTab, setTourTab] = useState<TabId>('home')
  const [loadError, setLoadError] = useState<string | null>(null)
  // A notification tap names its target before groups have loaded; park it here.
  const [pushTarget, setPushTarget] = useState<{
    groupId: string | null
    tmdbId: number | null
    mediaType: 'movie' | 'tv' | null
    /** A message tap: land in the thread. Carries no group at all for a DM. */
    conversationId: string | null
    /** A round's own news (it started, someone locked, a fight): that night's page. */
    sessionId: string | null
  } | null>(null)
  const [setup, setSetup] = useState<OnboardingProgress | undefined>(undefined)
  const [setupUid, setSetupUid] = useState<string | null>(null)
  /** The setup as it stood before a replay from Profile, so Back can restore it. */
  const [replayFrom, setReplayFrom] = useState<OnboardingProgress | null>(null)
  /**
   * Bumped when the app comes back to the foreground or a push is tapped.
   * Realtime does not replay what it missed while the phone slept, so the
   * screens that show live state load again on it.
   */
  const [refreshTick, setRefreshTick] = useState(0)
  /** A group made a moment ago: its page opens on "Add friends", once. */
  const [freshGroupId, setFreshGroupId] = useState<string | null>(null)

  // Tokens (lib/rewardsStore.ts): private to their owner, off with the flag.
  const rewardsOn = useFeatureFlag('rewards')

  // The active group: the stored/selected one, else the oldest, else null.
  const group =
    groups && groups.length > 0
      ? (groups.find((g) => g.id === activeGroupId) ?? groups[0])
      : null

  const lastUidRef = useRef<string | null>(null)
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      lastUidRef.current = data.session?.user.id ?? null
      setSession(data.session)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      // Reset navigation only when WHO is signed in changes. Token refreshes
      // and same-user re-auth (the current-password check) fire SIGNED_IN
      // too, and must not yank the view out from under the user.
      const before = lastUidRef.current
      const now = s?.user.id ?? null
      if (now === before) return
      lastUidRef.current = now
      if (now !== null && before === null) {
        // Signing in carries on from the address: the link you came by, or the
        // film you were reading signed out. Losing it would drop a new signup
        // on Home at the moment you can least afford to lose them.
        const to = pathToState(window.location.pathname)
        setTab(to.tab)
        setStack(to.stack)
        // The sign-in page was an entry of its own, over that address.
        if (signedOutPage()?.view.kind === 'signIn') window.history.back()
        return
      }
      // Signed out, or somebody else: nothing of the last person's page stays.
      window.history.replaceState(null, '', '/')
      setTab('home')
      setStack([])
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  // Signed out, the app goes back to its own colour: the last night was theirs.
  const signedOut = session === null
  useEffect(() => {
    if (signedOut) setHouseFilm(null)
  }, [signedOut])

  // Data effects key on WHO is signed in, not the session object: token
  // refreshes and same-user re-auth mint new session objects and must not
  // blank the app back to its loading gate.
  const uid = session?.user.id ?? null

  useEffect(() => {
    if (!uid) {
      setGroups(undefined)
      setSetup(undefined)
      setActiveGroupId(null)
      setMemberState({ groupId: null, list: NO_MEMBERS })
      setReplayFrom(null)
      setFreshGroupId(null)
      setLoadError(null)
      return
    }
    let cancelled = false
    setGroups(undefined)
    setSetup(undefined)
    setReplayFrom(null)
    setFreshGroupId(null)
    setLoadError(null)
    Promise.all([fetchMyGroups(uid), fetchOnboarding()])
      .then(([gs, progress]) => {
        if (cancelled) return
        setGroups(gs)
        setSetup(progress)
        setSetupUid(uid)
        setActiveGroupId(pickActiveGroup(gs, readStoredGroupId())?.id ?? null)
      })
      .catch((err) => {
        if (cancelled) return
        setLoadError(saidWhy(err, 'Your groups could not load.'))
      })
    return () => {
      cancelled = true
    }
  }, [uid])

  useEffect(() => {
    pruneScoreDrafts()
  }, [])

  // Tokens: load the signed-in user's summary; signed out or switched off, clear it.
  useEffect(() => {
    void refreshRewards(rewardsOn ? uid : null)
  }, [uid, rewardsOn])

  // Native only (no-op in the browser): register this device for pushes once
  // signed in. Permission prompt fires here on first run.
  useEffect(() => {
    if (uid && setup?.completed) void enablePush()
  }, [uid, setup?.completed])

  // Unread total for the Messages tab. Realtime keeps it honest without a
  // poll, and coming back to the app asks again, because realtime does not
  // replay what it missed. A failure leaves the last number, not a broken shell.
  useEffect(() => {
    if (!uid) {
      setUnreadTotal(0)
      return
    }
    let cancelled = false
    const refresh = () => {
      void fetchInbox(false)
        .then((rows) => {
          if (!cancelled) {
            setUnreadTotal(rows.reduce((sum, r) => sum + r.unreadCount, 0))
          }
        })
        .catch(() => {})
    }
    refresh()
    const unsubscribe = onInboxChange(refresh)
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [uid, refreshTick])

  // First-run setup uses real actions. The tab tour is now replay-only.

  // Notification taps land on the group's round/reveal: the tap handler binds
  // at mount (cold-start taps included) and parks the group id until the
  // group list is ready.
  useEffect(() => {
    void bindPushOpenHandler()
    const onOpen = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          groupId?: string | null
          tmdbId?: number | null
          mediaType?: 'movie' | 'tv' | null
          conversationId?: string | null
          sessionId?: string | null
        }>
      ).detail
      if (!detail) return
      setPushTarget({
        groupId: detail.groupId ?? null,
        tmdbId: detail.tmdbId ?? null,
        mediaType: detail.mediaType ?? null,
        conversationId: detail.conversationId ?? null,
        sessionId: detail.sessionId ?? null,
      })
      setRefreshTick((t) => t + 1)
    }
    window.addEventListener('mp:push-open', onOpen)
    return () => window.removeEventListener('mp:push-open', onOpen)
  }, [])

  const groupId = group?.id ?? null
  const members = memberState.groupId === groupId ? memberState.list : NO_MEMBERS
  useEffect(() => {
    if (!groupId) return
    let cancelled = false
    let timer: number | undefined
    // A blip here used to leave the round without a roster until relaunch.
    const load = (attempt: number) => {
      fetchMembers(groupId)
        .then((list) => {
          if (!cancelled) setMemberState({ groupId, list })
        })
        .catch(() => {
          if (!cancelled && attempt < 3) {
            timer = window.setTimeout(() => load(attempt + 1), 1500 * (attempt + 1))
          }
        })
    }
    load(0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [groupId, refreshTick])

  // Refresh whatever caches identity bits (name or avatar changed on Profile).
  const refreshMembers = useCallback(() => {
    if (!groupId) return
    fetchMembers(groupId)
      .then((list) =>
        setMemberState((prev) =>
          prev.groupId !== null && prev.groupId !== groupId ? prev : { groupId, list },
        ),
      )
      .catch(() => {})
  }, [groupId])

  // Refetch the group list after a rename / leave / delete. If the active
  // group is gone the picker falls back (or the create-group gate shows).
  const refreshGroups = useCallback(async () => {
    if (!uid) return
    const gs = await fetchMyGroups(uid)
    if (lastUidRef.current !== uid) return
    // Same list, same object: every screen keys its loads on `groups`, and a
    // refresh that changed nothing must not make them all load again.
    setGroups((prev) => (prev && JSON.stringify(prev) === JSON.stringify(gs) ? prev : gs))
    setActiveGroupId((prev) => pickActiveGroup(gs, prev)?.id ?? null)
  }, [uid])

  // Coming back to the app: the group list may have moved (added to a group,
  // removed from one) and every live count is as old as the last look.
  const lastResumeRef = useRef(0)
  useEffect(() => {
    if (!uid) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      if (now - lastResumeRef.current < 15_000) return
      lastResumeRef.current = now
      setRefreshTick((t) => t + 1)
      void refreshGroups().catch(() => {})
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [uid, refreshGroups])

  // ---- scroll memory for the view stack -----------------------------------
  //
  // Opening a title from the middle of a list and coming Back used to leave
  // you wherever the title page happened to be scrolled. Each push records
  // where the page under it was, and Back returns there. That page was
  // unmounted, so it has to load and grow before the offset exists: the
  // restore holds the position for a moment, and lets go the instant you
  // touch the screen.
  const savedScrollRef = useRef<number[]>([])
  const stopRestoreRef = useRef<(() => void) | null>(null)
  function forgetScroll() {
    stopRestoreRef.current?.()
    savedScrollRef.current = []
  }
  const settled = (views: StackView[]): StackView[] =>
    views.map((v) =>
      v.kind === 'title' && (v.discussGroupId || v.discussSeed)
        ? { ...v, discussGroupId: undefined, discussSeed: undefined }
        : v,
    )
  function rememberScroll() {
    stopRestoreRef.current?.()
    savedScrollRef.current[stack.length] = window.scrollY
    // Any push means the new group's page has had its one look at this; a
    // later remount (coming Back to it) must not reopen "Add friends".
    setFreshGroupId(null)
  }
  function restoreScroll(y: number) {
    stopRestoreRef.current?.()
    stopRestoreRef.current = holdScroll(y)
  }

  // A push about a group this device has not heard of yet (you were added a
  // minute ago) fetches the list once before giving up on the tap.
  const pushRefetchedRef = useRef(false)
  useEffect(() => {
    if (!pushTarget || !groups) return
    const known =
      pushTarget.groupId !== null && groups.some((g) => g.id === pushTarget.groupId)
    if (pushTarget.groupId && !known && !pushRefetchedRef.current) {
      pushRefetchedRef.current = true
      void refreshGroups()
        .catch(() => {})
        // a fresh object, so this effect runs again even if the list did not move
        .then(() => setPushTarget((t) => (t ? { ...t } : t)))
      return
    }
    pushRefetchedRef.current = false
    stopRestoreRef.current?.()
    savedScrollRef.current = []
    if (pushTarget.groupId && known) {
      setActiveGroupId(pushTarget.groupId)
      storeGroupId(pushTarget.groupId)
    }
    if (pushTarget.conversationId) {
      // a message lands IN the thread, with the inbox under it for Back
      setTab('messages')
      setStack([{ kind: 'thread', conversationId: pushTarget.conversationId }])
    } else if (pushTarget.tmdbId !== null && pushTarget.mediaType !== null) {
      // a comment reply lands on the title's discussion
      setStack([{ kind: 'title', tmdbId: pushTarget.tmdbId, mediaType: pushTarget.mediaType }])
    } else if (pushTarget.groupId && known) {
      // the night itself, with its group under it for Back
      setStack(pushTarget.sessionId ? [{ kind: 'night', groupId: pushTarget.groupId, sessionId: pushTarget.sessionId }] : [])
      setTab('rate')
      // Even when already on this tab and group, land the eye on the round.
      window.scrollTo(0, 0)
    }
    setPushTarget(null)
  }, [pushTarget, groups, refreshGroups])

  const openTitle: OpenTitle = (tmdbId, mediaType, options) => {
    const part = options?.part
    rememberScroll()
    setStack((s) => [
      ...settled(s),
      {
        kind: 'title',
        tmdbId,
        mediaType,
        // a season or episode of a show; films never carry one
        ...(part && mediaType === 'tv' ? { part } : {}),
        discussGroupId: options?.discuss?.groupId,
        discussSeed: options?.discuss?.seed,
      },
    ])
    window.scrollTo(0, 0)
  }
  function pushView(view: StackView) {
    rememberScroll()
    setStack((s) => [...settled(s), view])
    window.scrollTo(0, 0)
  }
  function popView() {
    const depth = Math.max(stack.length - 1, 0)
    const y = savedScrollRef.current[depth] ?? 0
    savedScrollRef.current.splice(depth)
    setStack((s) => s.slice(0, -1))
    restoreScroll(y)
  }

  // ---- the address bar mirrors the view stack ------------------------------
  //
  // One direction each way, and they must not chase each other: the effect
  // pushes only when the computed path actually DIFFERS from what is already
  // there, so applying a popstate (which sets state) does not immediately push
  // the entry back. `popstate` is the only listener; every other navigation in
  // the app just changes state and this follows.

  useEffect(() => {
    // Signed out the address is SignedOutShell's to write, and a link that
    // needs an account waits in it until sign-in can honour it.
    if (!session) return
    const path = stateToPath(tab, stack)
    const here = window.location.pathname
    if (path === here) return

    // Is the URL we are leaving one this app would ever have written? An
    // unknown path, or `/discover/` with a stray slash, is NOT — it has to be
    // CORRECTED in place. Pushing over it would leave a history entry that
    // parses back to the same state, so Back would land there, get rewritten,
    // and bounce the user straight forward again.
    const from = pathToState(here)
    const canonical = stateToPath(from.tab, from.stack) === here
    window.history[canonical ? 'pushState' : 'replaceState'](null, '', path)
  }, [tab, stack, session])

  useEffect(() => {
    function onPop() {
      // the solo card is open over a page at the same address: that Back is its
      if (backWasTaken()) return
      stopRestoreRef.current?.()
      savedScrollRef.current = []
      const next = pathToState(window.location.pathname)
      setTab(next.tab)
      setStack(next.stack)
      // Walking BACK onto a URL this app would never write has to be corrected
      // here, not by the effect above: popping an unknown path while already
      // on Home changes no state, so that effect never runs and the address
      // bar would keep claiming a page that isn't showing.
      const canonical = stateToPath(next.tab, next.stack)
      if (canonical !== window.location.pathname) {
        window.history.replaceState(null, '', canonical)
      }
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  // Stable so GroupScreen's one-shot effect doesn't re-arm every render.
  const clearStartNext = useCallback(() => setStartNextIn(null), [])
  /** The group's page, with the round picker open. */
  function startRoundIn(groupId: string) {
    switchGroup(groupId)
    setTab('rate')
    setStartNextIn(groupId)
    window.scrollTo(0, 0)
  }
  /** Every door to a night opens the same page. */
  function openNight(groupId: string, sessionId: string) {
    pushView({ kind: 'night', groupId, sessionId })
  }
  function selectTab(next: TabId) {
    forgetScroll()
    setStack([])
    setTab(next)
    setFreshGroupId(null)
    // Also what tapping the tab you are already on does: back to the top.
    window.scrollTo(0, 0)
  }
  // Switching groups stays WHERE YOU ARE (the Group tab switcher swaps the
  // group in place); flows that want a destination set the tab themselves.
  function switchGroup(id: string) {
    forgetScroll()
    setFreshGroupId(null)
    setActiveGroupId(id)
    storeGroupId(id)
    touchRecentGroup(id)
    setStack([])
  }

  if (loadError) {
    return (
      <div className="mp-column mx-auto flex min-h-dvh max-w-[480px] flex-col justify-end px-5">
        <Sticker name="skeptical" className="mb-6 h-32 self-start" />
        <h1 className="t-h1">That did not load.</h1>
        <p role="alert" className="t-body mb-8 mt-3">{loadError}</p>
        <CtaButton bleed onClick={() => window.location.reload()}>
          Try again
        </CtaButton>
        <div className="pb-safe" />
      </div>
    )
  }

  if (session === undefined) return <Splash />
  // Guideline 5.1.1(v): browsing is not account based, so signed-out visitors
  // get the catalogue (Discover + title pages) and are asked to sign in only
  // where a feature actually needs an account. SignedOutShell owns that whole
  // surface; AuthScreen is reached from inside it.
  if (session === null) return <SignedOutShell />
  if (groups === undefined) return <Splash note="loading your groups" />
  if (setup === undefined || setupUid !== uid) return <Splash note="loading your setup" />
  if (!setup.completed) {
    return <GuidedSetup key={session.user.id} userId={session.user.id} progress={setup} onCancel={replayFrom ? () => {
      // A replay from Profile: put the finished setup back, then pick up
      // anything the replay already saved (a new name, say).
      setSetup(replayFrom)
      setReplayFrom(null)
      window.scrollTo(0, 0)
      void refreshGroups().catch(() => {})
      void fetchOnboarding()
        .then((progress) => {
          if (lastUidRef.current === session.user.id && progress.completed) setSetup(progress)
        })
        .catch(() => {})
    } : undefined} onDone={async (joinedGroupId) => {
      const [, progress] = await Promise.all([refreshGroups(), fetchOnboarding()])
      if (lastUidRef.current !== session.user.id) return
      setSetup(progress)
      setReplayFrom(null)
      if (joinedGroupId) {
        switchGroup(joinedGroupId)
        setTab('rate')
      }
      window.scrollTo(0, 0)
    }} />
  }

  const userId = session.user.id
  const me = members.find((m) => m.userId === userId)
  const myName = me?.displayName ?? setup.displayName ?? 'You'
  const top = stack[stack.length - 1]
  // A thread's composer, a night's Lock band and the save band of a card you
  // score alone all sit where the tab bar would, so it steps aside for them.
  // Back is in their headers.
  const barHidden = top?.kind === 'thread' || top?.kind === 'night' || (top?.kind === 'title' && soloCardOpen)
  const nightGroup = top?.kind === 'night' ? (groups.find((g) => g.id === top.groupId) ?? null) : null
  const openGroupPage = (id: string) => {
    switchGroup(id)
    selectTab('rate')
  }
  // Joined from a list of open groups: land on that group's page.
  const joinedOpenGroup = async (id: string) => {
    await refreshGroups()
    switchGroup(id)
    setTab('rate')
    window.scrollTo(0, 0)
  }

  return (
    <div className="min-h-dvh">
      {top ? (
        <div className={`mp-column mx-auto w-full max-w-[480px] ${barHidden ? '' : 'pb-28'}`}>
          <div key={stackKey(top)} className="mp-rise">
            {top.kind === 'title' && (
              <TitleDetailScreen
                tmdbId={top.tmdbId}
                mediaType={top.mediaType}
                part={top.part ?? null}
                onOpenPart={(part) => openTitle(top.tmdbId, top.mediaType, { part })}
                groups={groups}
                userId={userId}
                discussGroupId={top.discussGroupId ?? null}
                discussSeed={top.discussSeed ?? null}
                onOpenSession={openNight}
                onBack={popView}
                onOpenGroup={openGroupPage}
                onOpenUser={(id) => pushView({ kind: 'user', userId: id })}
                onCardOpen={setSoloCardOpen}
              />
            )}
            {top.kind === 'user' && (
              <PublicProfileScreen
                userId={top.userId}
                viewerId={userId}
                viewerName={myName}
                onOpenPlaylist={(id) => pushView({ kind: 'playlist', playlistId: id })}
                onOpenTitle={openTitle}
                onOpenNight={openNight}
                onBack={popView}
              />
            )}
            {top.kind === 'playlist' && (
              <PlaylistScreen
                playlistId={top.playlistId}
                userId={userId}
                groups={groups}
                onOpenTitle={openTitle}
                onOpenUser={(id) => pushView({ kind: 'user', userId: id })}
                onOpenPlaylist={(id) => pushView({ kind: 'playlist', playlistId: id })}
                onBack={popView}
                onDeleted={popView}
                onFindTitles={() => selectTab('discover')}
              />
            )}
            {top.kind === 'thread' && (
              <ThreadScreen
                conversationId={top.conversationId}
                userId={userId}
                refreshTick={refreshTick}
                onOpenTitle={openTitle}
                onOpenPlaylist={(id) => pushView({ kind: 'playlist', playlistId: id })}
                onOpenUser={(id) => pushView({ kind: 'user', userId: id })}
                onOpenGroup={openGroupPage}
                onBack={popView}
              />
            )}
            {top.kind === 'groupHistory' && (
              <GroupHistoryScreen
                groupId={top.groupId}
                groupName={groups?.find((g) => g.id === top.groupId)?.name ?? 'This group'}
                userId={userId}
                onOpenSession={(sessionId) => openNight(top.groupId, sessionId)}
                onBack={popView}
              />
            )}
            {top.kind === 'night' &&
              (nightGroup ? (
                <NightScreen
                  group={nightGroup}
                  sessionId={top.sessionId}
                  userId={userId}
                  knownMembers={nightGroup.id === groupId ? members : NO_MEMBERS}
                  refreshTick={refreshTick}
                  onBack={popView}
                  onOpenTitle={openTitle}
                  onStartNext={() => startRoundIn(nightGroup.id)}
                  onReplaceNight={(sessionId) => {
                    setStack((s) => [
                      ...s.slice(0, -1),
                      { kind: 'night', groupId: nightGroup.id, sessionId },
                    ])
                    window.scrollTo(0, 0)
                  }}
                />
              ) : (
                // A link to a night in a group you are not in: say so, with a way out.
                <div className="px-5">
                  <div className="pt-safe pb-6">
                    <BackButton onClick={popView} />
                  </div>
                  <h1 className="t-h1">That night is not in your groups.</h1>
                  <p className="t-body mt-3 text-muted">Only the people in a group can open its nights.</p>
                </div>
              ))}
            {top.kind === 'moderation' && <ModerationScreen onBack={popView} />}
            {top.kind === 'rewards' && <RewardsScreen userId={userId} onBack={popView} />}
            {top.kind === 'createGroup' && (
              <CreateGroupScreen
                userId={userId}
                groupIds={groups.map((g) => g.id)}
                onBack={popView}
                onJoined={joinedOpenGroup}
                onCreated={(g) => {
                  setGroups((prev) => [...(prev ?? []), g])
                  setActiveGroupId(g.id)
                  storeGroupId(g.id)
                  forgetScroll()
                  setStack([])
                  // Its own page, with "Add friends" open: a group of one has
                  // nobody to score with, and Home said nothing about it.
                  setTab('rate')
                  setFreshGroupId(g.id)
                  window.scrollTo(0, 0)
                }}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="mp-column mx-auto w-full max-w-[480px] px-5 pb-28">
          {/* ---- The page's name, plus one top-right slot screens fill. Home, a
               group and You have better names than their tab's, so they draw
               their own top. ---- */}
          {(tab === 'discover' || tab === 'messages' || (tab === 'rate' && !group)) && (
            <header className="pt-safe flex min-h-11 items-end justify-between gap-3 pb-6">
              <h1 className="t-h1 min-w-0 truncate pb-1" style={{ fontSize: 'min(44px, 12.4vw)' }}>
                {TAB_TITLES[tab]}
              </h1>
              {/* Screens portal their own control in here. It holds nothing
                  else: React children and portal children in the SAME node
                  fight over unmount order. */}
              <div id={HEADER_ACTION_ID} className="flex shrink-0 items-center gap-2" />
            </header>
          )}

          {/* key remounts the screen on a tab change so entrances replay; only
              the Rate tab IS its group, so only it remounts on a group change */}
          <main key={tab === 'rate' ? `rate:${group?.id ?? 'none'}` : tab}>
            {tab === 'home' && (
              <HomeScreen
                groups={groups}
                userId={userId}
                refreshTick={refreshTick}
                onOpenTitle={openTitle}
                onOpenPlaylist={(id) => pushView({ kind: 'playlist', playlistId: id })}
                onExplore={() => selectTab('discover')}
                onOpenGroups={() => selectTab('rate')}
                onStartRound={startRoundIn}
                onOpenNight={openNight}
              />
            )}
            {tab === 'discover' && <DiscoverScreen userId={userId} onOpenTitle={openTitle} />}
            {tab === 'rate' &&
              (group ? (
                <GroupScreen
                  group={group}
                  groups={groups}
                  members={members}
                  userId={userId}
                  onMembersChanged={refreshMembers}
                  onGroupsChanged={refreshGroups}
                  onOpenTitle={openTitle}
                  onOpenUser={(id) => pushView({ kind: 'user', userId: id })}
                  onSwitchGroup={switchGroup}
                  onCreateGroup={() => pushView({ kind: 'createGroup' })}
                  onOpenPlaylist={(id) => pushView({ kind: 'playlist', playlistId: id })}
                  onOpenHistory={(id) => pushView({ kind: 'groupHistory', groupId: id })}
                  onOpenNight={openNight}
                  startOnMount={startNextIn === group.id}
                  onStartShown={clearStartNext}
                  refreshTick={refreshTick}
                  addFriendsOnMount={freshGroupId === group.id}
                />
              ) : (
                <NoGroupYet
                  headline="Movie night takes a group."
                  note="Pick something together, score it blind, then bring the lights up on what everyone really thought."
                  userId={userId}
                  onCreate={() => pushView({ kind: 'createGroup' })}
                  onJoined={joinedOpenGroup}
                />
              ))}
            {tab === 'messages' && (
              <MessagesScreen
                userId={userId}
                refreshTick={refreshTick}
                onOpenThread={(conversationId) => pushView({ kind: 'thread', conversationId })}
              />
            )}
            {tab === 'profile' && (
              <ProfileScreen
                userId={userId}
                displayName={myName}
                groups={groups}
                activeGroupId={group?.id ?? null}
                onDiscover={() => selectTab('discover')}
                onAddPeople={(id) => {
                  switchGroup(id)
                  selectTab('rate')
                  // after the two above, which both clear it
                  setFreshGroupId(id)
                }}
                onCreateGroup={() => pushView({ kind: 'createGroup' })}
                onOpenTitle={openTitle}
                onOpenUser={(id) => pushView({ kind: 'user', userId: id })}
                onOpenPlaylist={(id) => pushView({ kind: 'playlist', playlistId: id })}
                onNameChanged={() => {
                  refreshMembers()
                  // `myName` falls back to the setup's copy when you are in
                  // no group, so that copy has to hear about it too.
                  void fetchOnboarding()
                    .then((progress) => {
                      if (lastUidRef.current === userId && progress.completed) setSetup(progress)
                    })
                    .catch(() => {})
                }}
                onGroupsChanged={refreshGroups}
                onRestartSetup={() => {
                  forgetScroll()
                  setStack([])
                  setReplayFrom(setup)
                  setSetup({ ...setup, completed: false, rubricId: null })
                  window.scrollTo(0, 0)
                }}
                onReplayTour={() => {
                  forgetScroll()
                  setStack([])
                  setTourTab('home')
                  setTab('home')
                  setTourActive(true)
                  window.scrollTo(0, 0)
                }}
                onOpenModeration={() => pushView({ kind: 'moderation' })}
                onOpenRewards={() => pushView({ kind: 'rewards' })}
              />
            )}
          </main>

        </div>
      )}

      <TokenToast />
      <StatusStrip />

      {!barHidden && (
        <BottomNav
          active={tab}
          onSelect={selectTab}
          unread={unreadTotal}
          highlight={tourActive ? tourTab : null}
        />
      )}

      {tourActive && (
        <FirstRunTour
          onStep={(t) => {
            // a view pushed over the tabs would hide the tab being shown
            setStack([])
            setTourTab(t)
            setTab(t)
            window.scrollTo(0, 0)
          }}
          onDone={() => {
            setTourActive(false)
            // back where "Replay the tour" lives
            setTab('profile')
            window.scrollTo(0, 0)
          }}
        />
      )}
    </div>
  )
}

export default App
