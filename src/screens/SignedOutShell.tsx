import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Mascot } from '../components/Mascot'
import { OpenGroups } from '../components/OpenGroups'
import { StatusStrip } from '../components/StatusStrip'
import { CtaButton, PageHead } from '../components/ui'
import { getAuthLinkError } from '../lib/authLinks'
import { holdScroll } from '../lib/scrollRestore'
import { currentPage, pageAbove, pageAddress } from '../lib/signedOutPage'
import type { SignedOutPage, SignedOutView } from '../lib/signedOutPage'
import { AuthScreen } from './AuthScreen'
import { DiscoverScreen } from './DiscoverScreen'
import { TitleDetailScreen } from './TitleDetailScreen'

// App Store guideline 5.1.1(v): an app may require an account for
// account-based features, but NOT for the rest. Browsing the catalogue is not
// account based, so signed out the app opens with Discover on the page (the
// full TMDB lineup, search, filters, and title pages with cast, overview and
// where to watch) and asks for an account only at the point a feature
// genuinely needs one (rating, saving, groups, messages, discussion).
//
// Deliberately self-contained: the signed-in shell in App.tsx (tabs, groups,
// members, URL sync, push routing, tour) all assumes a session, and threading
// `null` through it would put a sign-in branch in dozens of places. This is
// the whole signed-out surface in one file.

const column = 'mp-column mx-auto w-full max-w-[480px]'

export function SignedOutShell() {
  const [page, setPage] = useState<SignedOutPage>(() =>
    getAuthLinkError() === null ? currentPage() : { view: { kind: 'signIn' }, under: 0 },
  )
  const { view } = page
  // Where each page was scrolled when another opened over it, so Back returns
  // there (Discover keeps its own results too; see its memo).
  const leftAtRef = useRef<number[]>([])
  const stopRestoreRef = useRef<(() => void) | null>(null)
  useEffect(() => () => stopRestoreRef.current?.(), [])

  const pageRef = useRef(page)
  useEffect(() => {
    pageRef.current = page
  }, [page])
  const open = useCallback((next: SignedOutView) => {
    const { under } = pageRef.current
    stopRestoreRef.current?.()
    leftAtRef.current[under] = window.scrollY
    const to = { view: next, under: under + 1 }
    window.history.pushState({ signedOut: to }, '', pageAddress(next, window.location.pathname))
    setPage(to)
    window.scrollTo(0, 0)
  }, [])
  const openAuth = () => open({ kind: 'signIn' })
  /** Our own Back is the browser's, except from a page that a link opened. */
  function back() {
    if (page.under > 0) {
      window.history.back()
      return
    }
    const to = { view: pageAbove(view), under: 0 }
    window.history.replaceState({ signedOut: to }, '', pageAddress(to.view, '/'))
    setPage(to)
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    const onPop = () => {
      stopRestoreRef.current?.()
      const to = currentPage()
      setPage(to)
      stopRestoreRef.current = holdScroll(leftAtRef.current[to.under] ?? 0)
    }
    // A sign-in link that failed while the app was open: say so where the code
    // goes, over whatever you were reading.
    const onLinkError = () => {
      if (pageRef.current.view.kind === 'signIn') window.scrollTo(0, 0)
      else open({ kind: 'signIn' })
    }
    window.addEventListener('popstate', onPop)
    window.addEventListener('mp:auth-link-error', onLinkError)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('mp:auth-link-error', onLinkError)
    }
  }, [open])

  if (view.kind === 'signIn') return <AuthScreen onBack={back} />

  if (view.kind === 'title') {
    return (
      <div className="min-h-dvh">
        <StatusStrip />
        <main
          key={`title:${view.mediaType}:${view.tmdbId}:${view.part ? `${view.part.season}:${view.part.episode ?? ''}` : ''}`}
          className={`${column} pb-16`}
        >
          <div className="mp-rise">
            <TitleDetailScreen
              tmdbId={view.tmdbId}
              mediaType={view.mediaType}
              part={view.part ?? null}
              onOpenPart={(part) => open({ ...view, part: part ?? undefined })}
              groups={[]}
              userId={null}
              onSignIn={openAuth}
              onBack={back}
              onOpenGroup={openAuth}
            />
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-dvh">
      <StatusStrip />
      <main key={view.kind} className={`${column} px-5 pb-16`}>
        {view.kind === 'groups' ? (
          <div className="mp-rise">
            <PageHead onBack={back} note="Movie nights with room for you. You need an account to join one, not to look.">
              Find a group
            </PageHead>
            <OpenGroups userId={null} onSignIn={openAuth} />
          </div>
        ) : (
          <>
            <Pitch onStart={openAuth} />
            <section aria-labelledby="look-around" className="pt-6">
              <div className="flex items-end justify-between gap-4">
                <h2 id="look-around" className="t-h1">
                  Look around
                </h2>
                <button type="button" onClick={() => open({ kind: 'groups' })} className="mp-chip shrink-0">
                  Find a group
                </button>
              </div>
              <p className="t-body mb-5 mt-1.5 text-muted">Every film and show. No account needed.</p>
              <DiscoverScreen userId={null} onOpenTitle={(tmdbId, mediaType) => open({ kind: 'title', tmdbId, mediaType })} />
            </section>
          </>
        )}
      </main>
    </div>
  )
}

/** The lights come up once. Back from a film finds them on. */
let lightsAreUp = false

/**
 * The first thing a stranger sees: what this is, in one breath, and the way in.
 * The second sentence does what it says. The first screen stops short of the
 * bottom so that the films under it show there are films under it.
 */
function Pitch({ onStart }: { onStart: () => void }) {
  const id = useId()
  const [seen] = useState(() => lightsAreUp || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [lit, setLit] = useState(seen)
  useEffect(() => {
    const timer = setTimeout(() => {
      lightsAreUp = true
      setLit(true)
    }, 650)
    return () => clearTimeout(timer)
  }, [])
  // The size below is worked out for Mona Sans, which comes over the network.
  // Until it is here the system's own face stands in, a third wider: then the
  // type gets smaller, and no line loses its end.
  const head = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const el = head.current
    if (!el) return
    let live = true
    const measure = () => {
      if (!live || el.clientWidth === 0) return
      el.style.setProperty('--room', '1')
      el.style.setProperty('--room', String(Math.min(1, el.clientWidth / el.scrollWidth)))
    }
    measure()
    void document.fonts?.ready.then(measure)
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => {
      live = false
      watch.disconnect()
    }
  }, [])
  const line = (words: string) => (
    // the trailing space keeps the words apart for a screen reader
    <span key={words} className="block whitespace-nowrap">
      {words}{' '}
    </span>
  )
  return (
    <section aria-labelledby={id} className="flex min-h-[calc(100dvh-88px-env(safe-area-inset-bottom))] flex-col">
      <header className="pt-safe flex items-center justify-between gap-4 pb-3">
        <p className="t-h3">Mash Potato</p>
        <button type="button" onClick={onStart} className="t-row -mr-3 min-h-11 px-3 active:opacity-60">
          Sign in
        </button>
      </header>
      {/* Set by hand, so that each sentence keeps its own lines. The longest of
          them is just under five times as wide as the type is tall; on a short
          screen the type gives way before the mascot does. */}
      <h1
        ref={head}
        id={id}
        className="t-film"
        style={{ fontSize: 'calc(min((min(100vw, 480px) - 40px) / 5.02, 9.6dvh) * var(--room, 1))', lineHeight: 0.86 }}
      >
        {['You and your', 'friends score', 'the film blind.'].map(line)}
        <span className={`block transition-colors duration-500 ${lit ? 'text-accent' : 'text-surface-2'}`}>
          {['Then the lights', 'come up.'].map(line)}
        </span>
      </h1>
      <div className={`relative min-h-[190px] flex-1 ${seen ? '' : 'mp-land'}`}>
        {/* feet on the band, finger at the words, head clear of the last full stop */}
        <Mascot flip className="absolute -bottom-4 -right-5 z-10 h-[calc(100%+12px)] max-h-[420px] w-auto max-w-none" />
      </div>
      <div className="bleed-x [&>.mp-btn]:!min-h-[76px] [&>.mp-btn]:!text-[28px]">
        <CtaButton arrow onClick={onStart}>
          Start a group
        </CtaButton>
      </div>
    </section>
  )
}
