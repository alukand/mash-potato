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
  readStoredTab,
  storeGroupId,
  storeTab,
  touchRecentGroup,
} from './lib/activeGroup'
import { bindPushOpenHandler, enablePush } from './lib/push'
import { pathToState, stateToPath, stackKey } from './lib/urlState'
import type { OpenTitle, StackView } from './lib/urlState'
import { Logo } from './components/Logo'
import { Mascot } from './components/Mascot'
import { Sticker } from './components/Sticker'
import { BottomNav } from './components/BottomNav'
import { FirstRunTour } from './components/FirstRunTour'
import { GuidedSetup } from './components/GuidedSetup'
import { CtaButton, HEADER_ACTION_ID, MessagesButton } from './components/ui'
import { MessagesScreen } from './screens/MessagesScreen'
import { ThreadScreen } from './screens/ThreadScreen'
import type { TabId } from './components/BottomNav'
import { SignedOutShell } from './screens/SignedOutShell'
import { CreateGroupScreen } from './screens/CreateGroupScreen'
import { HomeScreen } from './screens/HomeScreen'
import { DiscoverScreen } from './screens/DiscoverScreen'
import { GroupScreen } from './screens/GroupScreen'
import { GroupHistoryScreen } from './screens/GroupHistoryScreen'
import ModerationScreen from './screens/ModerationScreen'
import { MoreSheet } from './components/MoreSheet'
import type { ProfileSection } from './screens/ProfileScreen'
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
    <>
      <section className="mp-rise mp-card rounded-[26px] p-6 text-center">
        {/* movie night with your crew: the thing a group is for */}
        <Sticker name="popcorn" className="mx-auto mb-4 h-24" />
        <h2 className="font-display text-[24px] font-semibold leading-tight">{headline}</h2>
        <p className="mt-2 text-[13px] leading-snug text-muted">{note}</p>
        <CtaButton onClick={onCreate} className="mt-5 min-h-12 w-full text-[14px]">
          Create a group
        </CtaButton>
        <button
          type="button"
          aria-expanded={finding}
          onClick={() => setFinding((open) => !open)}
          className="mt-2.5 min-h-12 w-full rounded-full border border-line text-[14px] font-semibold text-text transition-colors hover:border-teal/50 active:bg-surface-2"
        >
          {finding ? 'Hide open groups' : 'Find a group to join'}
        </button>
        <p className="mt-3 text-[13px] leading-snug text-muted">
          Joining a friend's private group? Ask them to add you; they can find you by your name.
        </p>
      </section>
      {/* Open groups are cards of their own, so the finder sits under this
          card, never inside it. */}
      {finding && (
        <div className="mp-rise mt-5">
          <OpenGroups userId={userId} onJoined={onJoined} />
        </div>
      )}
    </>
  )
}

// The mascot at about the size the native launch screen shows it (a 560px
// figure on its 2732px image), so launch reads as one continuous screen.
function Splash({ note }: { note?: string }) {
  return (
    <div className="grid min-h-dvh place-items-center">
      <div className="mp-rise flex flex-col items-center">
        <Mascot className="w-[176px]" />
        <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.3em] text-muted">
          {note ?? 'loading'}
        </p>
      </div>
    </div>
  )
}

/**
 * Where the app should open.
 *
 * A deep link wins outright. Only a bare `/` defers to the remembered tab —
 * on the web that keeps a returning visitor where they left off, and on
 * native every launch is `/` so the behaviour is exactly what it always was.
 */
function initialLocation(): { tab: TabId; stack: StackView[] } {
  const path = window.location.pathname
  // ONLY a bare root defers to the remembered tab. `/discover` is a request,
  // not an absence of one, so it must not be overridden by what you happened
  // to be looking at last time.
  if (path === '' || path === '/') {
    return { tab: readStoredTab() ?? 'home', stack: [] }
  }
  return pathToState(path)
}

function App() {
  const [initial] = useState(initialLocation)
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
  const [stack, setStack] = useState<StackView[]>([])
  /**
   * A night the history screen asked to reopen. It lives up here because the
   * pushed view and the Rate tab never coexist — the hand-off has to survive
   * the stack being cleared.
   */
  const [openSessionId, setOpenSessionId] = useState<string | null>(null)
  /** Unread across every conversation, for the header envelope's dot. */
  const [unreadTotal, setUnreadTotal] = useState(0)
  /** The More menu is a sheet over the current screen, not a fifth tab. */
  const [moreOpen, setMoreOpen] = useState(false)
  /** Which Profile list a Home stat tile asked for; cleared once scrolled. */
  const [profileFocus, setProfileFocus] = useState<ProfileSection | null>(null)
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
  /**
   * A deep link has to survive sign-in.
   *
   * The reset below fires on the FIRST session too, so without this a shared
   * link would drop a brand-new signup on Home — at exactly the moment you
   * can least afford to lose them. Consumed once: a later account switch
   * still resets, because by then the link has been honoured.
   */
  const pendingDeepLinkRef = useRef<{ tab: TabId; stack: StackView[] } | null>(
    window.location.pathname !== '/' && window.location.pathname !== ''
      ? initial
      : null,
  )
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
      const nextUid = s?.user.id ?? null
      if (nextUid !== lastUidRef.current) {
        lastUidRef.current = nextUid
        const deepLink = pendingDeepLinkRef.current
        pendingDeepLinkRef.current = null
        if (deepLink && nextUid) {
          setTab(deepLink.tab)
          setStack(deepLink.stack)
        } else {
          setTab('home')
          setStack([])
        }
      }
    })
    return () => sub.subscription.unsubscribe()
  }, [initial])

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
        setLoadError(err instanceof Error ? err.message : 'Could not load your groups')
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

  // Unread total for the header envelope. Realtime keeps it honest without a
  // poll; a failure just leaves the dot off rather than breaking the shell.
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
  }, [uid])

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
        }>
      ).detail
      if (!detail) return
      setPushTarget({
        groupId: detail.groupId ?? null,
        tmdbId: detail.tmdbId ?? null,
        mediaType: detail.mediaType ?? null,
        conversationId: detail.conversationId ?? null,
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
    if (y <= 0) {
      window.scrollTo(0, 0)
      return
    }
    const started = performance.now()
    let frame = 0
    let steadySince = 0
    let lastHeight = 0
    const stop = () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('touchstart', stop)
      window.removeEventListener('pointerdown', stop)
      window.removeEventListener('wheel', stop)
      window.removeEventListener('keydown', stop)
      if (stopRestoreRef.current === stop) stopRestoreRef.current = null
    }
    const step = () => {
      const now = performance.now()
      const height = document.documentElement.scrollHeight
      if (height - window.innerHeight >= y) {
        if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y)
        if (height !== lastHeight || steadySince === 0) steadySince = now
      }
      lastHeight = height
      // Done once it has sat there on a steady page for a beat, or the page
      // never grew that tall.
      if ((steadySince > 0 && now - steadySince > 500) || now - started > 2500) {
        stop()
        return
      }
      frame = requestAnimationFrame(step)
    }
    window.addEventListener('touchstart', stop, { passive: true })
    window.addEventListener('pointerdown', stop, { passive: true })
    window.addEventListener('wheel', stop, { passive: true })
    window.addEventListener('keydown', stop)
    stopRestoreRef.current = stop
    frame = requestAnimationFrame(step)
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
      // a message lands IN the thread, not on a tab. Two entries so Back
      // walks out to the message centre rather than dumping you on Home.
      setStack([
        { kind: 'messages' },
        { kind: 'thread', conversationId: pushTarget.conversationId },
      ])
    } else if (pushTarget.tmdbId !== null && pushTarget.mediaType !== null) {
      // a comment reply lands on the title's discussion
      setStack([{ kind: 'title', tmdbId: pushTarget.tmdbId, mediaType: pushTarget.mediaType }])
    } else if (pushTarget.groupId && known) {
      setStack([])
      setTab('rate')
      storeTab('rate')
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
    // Signed out we render AuthScreen over whatever the path asked for, and
    // rewriting the URL then would throw the deep link away before sign-in
    // could honour it.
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
  const clearOpenSession = useCallback(() => setOpenSessionId(null), [])
  function selectTab(next: TabId) {
    forgetScroll()
    setStack([])
    setTab(next)
    storeTab(next)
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
      <div className="grid min-h-dvh place-items-center px-5">
        <div className="mp-rise flex flex-col items-center text-center">
          <Sticker name="skeptical" className="h-28" />
          <p className="mt-4 max-w-[300px] text-[13px] leading-snug text-coral">{loadError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-full border border-line px-5 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted hover:text-text"
          >
            Retry
          </button>
        </div>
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
        storeTab('rate')
      }
      window.scrollTo(0, 0)
    }} />
  }

  const userId = session.user.id
  const me = members.find((m) => m.userId === userId)
  const myName = me?.displayName ?? setup.displayName ?? 'You'
  const top = stack[stack.length - 1]
  // The composer sits where the tab bar would: a thread hides the bar (Back is
  // in its header) instead of resting its text field underneath it.
  const inThread = top?.kind === 'thread'
  const joinedOpenGroup = async (id: string) => {
    await refreshGroups()
    switchGroup(id)
    window.scrollTo(0, 0)
  }

  return (
    <div className="min-h-dvh">
      {top ? (
        <div className={`mx-auto w-full max-w-[480px] ${inThread ? '' : 'pb-32'}`}>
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
                onOpenSession={(groupId, sessionId) => {
                  // Same door GroupLog and GroupHistory open: the Reveal lives
                  // on the Rate tab, where late scoring and backfill also are.
                  switchGroup(groupId)
                  setOpenSessionId(sessionId)
                  setStack([])
                  setTab('rate')
                  storeTab('rate')
                  window.scrollTo(0, 0)
                }}
                onBack={popView}
                onStartedSession={(groupId) => {
                  switchGroup(groupId)
                  setTab('rate')
                  storeTab('rate')
                  window.scrollTo(0, 0)
                }}
              />
            )}
            {top.kind === 'user' && (
              <PublicProfileScreen
                userId={top.userId}
                onOpenPlaylist={(id) => pushView({ kind: 'playlist', playlistId: id })}
                onOpenTitle={openTitle}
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
              />
            )}
            {top.kind === 'messages' && (
              <MessagesScreen
                userId={userId}
                onOpenThread={(conversationId) => pushView({ kind: 'thread', conversationId })}
                onBack={popView}
              />
            )}
            {top.kind === 'thread' && (
              <ThreadScreen
                conversationId={top.conversationId}
                userId={userId}
                onOpenTitle={openTitle}
                onBack={popView}
              />
            )}
            {top.kind === 'groupHistory' && (
              <GroupHistoryScreen
                groupId={top.groupId}
                groupName={groups?.find((g) => g.id === top.groupId)?.name ?? 'This group'}
                userId={userId}
                onOpenSession={(sessionId) => {
                  // Land on the Rate tab with that night open: the Reveal (and
                  // late scoring) lives there, not on a read-only history page.
                  setActiveGroupId(top.groupId)
                  storeGroupId(top.groupId)
                  setOpenSessionId(sessionId)
                  forgetScroll()
                  setStack([])
                  setTab('rate')
                  storeTab('rate')
                  window.scrollTo(0, 0)
                }}
                onBack={popView}
              />
            )}
            {top.kind === 'moderation' && <ModerationScreen onBack={popView} />}
            {top.kind === 'rewards' && <RewardsScreen userId={userId} onBack={popView} />}
            {top.kind === 'createGroup' && (
              <CreateGroupScreen
                userId={userId}
                onBack={popView}
                onCreated={(g) => {
                  setGroups((prev) => [...(prev ?? []), g])
                  setActiveGroupId(g.id)
                  storeGroupId(g.id)
                  forgetScroll()
                  setStack([])
                  // Its own page, with "Add friends" open: a group of one has
                  // nobody to score with, and Home said nothing about it.
                  setTab('rate')
                  storeTab('rate')
                  setFreshGroupId(g.id)
                  window.scrollTo(0, 0)
                }}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-[480px] px-5 pb-32">
          {/* ---- Header: the brand, plus one top-right slot screens fill ---- */}
          <header className="pt-safe flex items-center gap-2.5 pb-5">
            <Logo className="h-11 w-11" />
            <h1 className="truncate font-display text-[24px] font-semibold leading-none tracking-tight">
              Mash Potato
            </h1>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {/* App owns the message centre (it is cross-tab); screens portal
                  their own settings control into the slot beside it. Keeping
                  them separate matters: React children and portal children in
                  the SAME node fight over unmount order. */}
              <MessagesButton
                unread={unreadTotal}
                onClick={() => pushView({ kind: 'messages' })}
              />
              <div id={HEADER_ACTION_ID} className="flex items-center gap-2" />
            </div>
          </header>

          {/* key remounts the screen on a tab change so entrances replay; only
              the Rate tab IS its group, so only it remounts on a group change */}
          <main key={tab === 'rate' ? `rate:${group?.id ?? 'none'}` : tab}>
            {tab === 'home' && (
              <HomeScreen
                groups={groups}
                userId={userId}
                refreshTick={refreshTick}
                onOpenGroup={(groupId, dest) => {
                  switchGroup(groupId)
                  selectTab(dest)
                }}
                onOpenTitle={openTitle}
                onExplore={() => selectTab('discover')}
                onOpenRate={() => selectTab('rate')}
                onOpenRewards={() => pushView({ kind: 'rewards' })}
                onOpenList={(section) => {
                  setStack([])
                  setTab('profile')
                  storeTab('profile')
                  // Profile scrolls itself once its lists have loaded — from
                  // here we only say which one.
                  setProfileFocus(section)
                }}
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
                  onStartedInGroup={switchGroup}
                  onOpenHistory={(id) => pushView({ kind: 'groupHistory', groupId: id })}
                  openSessionId={openSessionId}
                  onSessionOpened={clearOpenSession}
                  refreshTick={refreshTick}
                  addFriendsOnMount={freshGroupId === group.id}
                />
              ) : (
                <NoGroupYet
                  headline="Rating happens in a group"
                  note="Pick a title together, score it blind, then catch the Reveal as a crew."
                  userId={userId}
                  onCreate={() => pushView({ kind: 'createGroup' })}
                  onJoined={joinedOpenGroup}
                />
              ))}
            {tab === 'profile' && (
              <ProfileScreen
                userId={userId}
                displayName={myName}
                groups={groups}
                activeGroupId={group?.id ?? null}
                onSwitchGroup={(id) => {
                  // A group tap needs a destination: land on Rate so the
                  // switch is visible (Home is group-agnostic).
                  switchGroup(id)
                  selectTab('rate')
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
                focusSection={profileFocus}
                onFocusHandled={() => setProfileFocus(null)}
              />
            )}
          </main>

        </div>
      )}

      <TokenToast />

      {!inThread && (
        <BottomNav
          active={tab}
          onSelect={selectTab}
          onMore={() => setMoreOpen(true)}
          unread={unreadTotal}
          highlight={tourActive ? tourTab : null}
        />
      )}

      {moreOpen && (
        <MoreSheet
          userId={userId}
          unread={unreadTotal}
          onMessages={() => {
            setMoreOpen(false)
            pushView({ kind: 'messages' })
          }}
          onNewGroup={() => {
            setMoreOpen(false)
            pushView({ kind: 'createGroup' })
          }}
          onModeration={() => {
            setMoreOpen(false)
            pushView({ kind: 'moderation' })
          }}
          onRewards={() => {
            setMoreOpen(false)
            pushView({ kind: 'rewards' })
          }}
          onClose={() => setMoreOpen(false)}
        />
      )}

      {tourActive && (
        <FirstRunTour
          onStep={(t) => {
            // a view pushed over the tabs would hide the tab being shown
            setStack([])
            setTourTab(t)
            setTab(t)
            storeTab(t)
            window.scrollTo(0, 0)
          }}
          onDone={() => {
            setTourActive(false)
            // back where "Replay the tour" lives
            setTab('profile')
            storeTab('profile')
            window.scrollTo(0, 0)
          }}
        />
      )}
    </div>
  )
}

export default App
