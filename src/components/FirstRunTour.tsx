import { useEffect, useState } from 'react'
import type { TabId } from './BottomNav'
import { CtaButton } from './ui'

interface TourStep {
  tab: TabId
  /** Value of the target's data-tour attribute; the spotlight cuts around it. */
  anchor: string
  title: string
  body: string
}

// Every step names the thing it points at, and none says "tap": only Next
// moves the tour on. Anchors are data-tour attributes, so a step can point at
// any element on any screen, not just a tab.
const TOUR_STEPS: TourStep[] = [
  {
    tab: 'home',
    anchor: 'tab-home',
    title: 'Home is your overview',
    body: 'Live rounds, fresh reveals, and your saved list, across every group you are in.',
  },
  {
    tab: 'discover',
    anchor: 'tab-discover',
    title: 'Discover finds the next one',
    body: 'One search covers films and shows. The shelves run deep: trending, anime, hidden gems, and rows picked from what you rate.',
  },
  {
    tab: 'rate',
    anchor: 'tab-rate',
    title: 'Rate is movie night',
    body: 'Pick a title, everyone scores blind, then the Reveal drops every number at once.',
  },
  {
    tab: 'rate',
    anchor: 'settings',
    title: 'Settings sits up here',
    body: 'Same corner on every screen. This is where your group picks how it scores, and who is in it.',
  },
  {
    tab: 'profile',
    anchor: 'tab-profile',
    title: 'Profile is you',
    body: 'Your look, your groups, your playlists and friends, plus your account and data.',
  },
]

interface FirstRunTourProps {
  /** The tour drives the active tab so each step shows its real screen. */
  onStep: (tab: TabId) => void
  onDone: () => void
}

/** Where the card can sit without covering the thing we're pointing at. */
type Rect = { top: number; left: number; width: number; height: number }

const PAD = 8

/** A step's target as it sits on screen right now, or null if it is not there. */
function anchorRect(anchor: string): Rect | null {
  const r = document.querySelector<HTMLElement>(`[data-tour="${anchor}"]`)?.getBoundingClientRect()
  return r && r.width > 0 && r.height > 0
    ? { top: r.top, left: r.left, width: r.width, height: r.height }
    : null
}

// First-run walkthrough: dims the app, cuts a hole around the element each
// step is about, and shows the real screen behind. Skippable, shown once
// (mp.toured) and replayable from Profile.
export function FirstRunTour({ onStep, onDone }: FirstRunTourProps) {
  const [step, setStep] = useState(0)
  const [rect, setRect] = useState<Rect | null>(null)
  // Steps skipped so far, so the count on the card never jumps a number.
  const [skipped, setSkipped] = useState(0)
  const current = TOUR_STEPS[step]
  const lastStep = step === TOUR_STEPS.length - 1

  // Measure the step's target. The screen behind swaps on every step, so poll
  // until it mounts rather than measuring once and giving up. Timers, not
  // requestAnimationFrame: rAF is throttled to nothing in background tabs and
  // headless runs, and this must not depend on a frame ever being painted.
  useEffect(() => {
    let tries = 0
    let timer: ReturnType<typeof setTimeout>
    setRect(null)
    const measure = () => {
      const r = anchorRect(current.anchor)
      if (r) setRect(r)
      return r !== null
    }
    const poll = () => {
      // ~2s of retries; a missing anchor just leaves the plain dim in place.
      if (measure() || tries++ > 40) return
      timer = setTimeout(poll, 50)
    }
    poll()
    // The target can move under us (rotation, keyboard, layout settling).
    const remeasure = () => void measure()
    window.addEventListener('resize', remeasure)
    window.addEventListener('scroll', remeasure, true)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('resize', remeasure)
      window.removeEventListener('scroll', remeasure, true)
    }
  }, [current.anchor, step])

  function advance() {
    // Skip a step with nothing to point at (the Settings pill on an account
    // with no group). Only a step on the tab already showing can be judged:
    // its target is on screen by now or it never will be. A step on another
    // tab has to mount first, so it keeps the plain-dim fallback.
    let next = step + 1
    while (
      next < TOUR_STEPS.length &&
      TOUR_STEPS[next].tab === current.tab &&
      !anchorRect(TOUR_STEPS[next].anchor)
    ) {
      next++
    }
    if (next >= TOUR_STEPS.length) {
      onDone()
      return
    }
    const jumped = next - step - 1
    setSkipped((n) => n + jumped)
    setStep(next)
    onStep(TOUR_STEPS[next].tab)
  }

  // Keep the card clear of the hole: below it when the target is up top,
  // above the nav otherwise.
  const cardStyle =
    rect !== null && rect.top < window.innerHeight / 2
      ? { top: rect.top + rect.height + PAD + 12 }
      : { bottom: 'calc(max(1rem, env(safe-area-inset-bottom)) + 72px)' }

  return (
    <>
      {/* Takes every tap that is not on the card: the screen behind is there
          to look at, and opening something on it would leave the tour
          narrating a page that is gone. Transparent. It shares the nav's
          layer rather than the dim's because the tabs sit above the dim, and
          it wins that tie by mounting after the nav. */}
      <div aria-hidden className="fixed inset-0 z-20" />

      {rect ? (
        // The cutout: a transparent box at the target with a huge shadow
        // spread, so everything EXCEPT the target dims. Survives
        // prefers-reduced-motion, which flattens the pulse to nothing.
        <div
          aria-hidden
          className="pointer-events-none fixed z-10 rounded-2xl ring-2 ring-gold/70"
          style={{
            top: rect.top - PAD,
            left: rect.left - PAD,
            width: rect.width + PAD * 2,
            height: rect.height + PAD * 2,
            boxShadow: '0 0 0 9999px rgba(11,12,16,0.78)',
          }}
        />
      ) : (
        <div className="fixed inset-0 z-10 bg-bg/70" aria-hidden />
      )}

      <div className="fixed inset-x-5 z-20 mx-auto max-w-[400px]" style={cardStyle}>
        <div key={step} className="mp-rise mp-card rounded-[22px] p-5">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-gold">
            {step + 1 - skipped} of {TOUR_STEPS.length - skipped}
          </p>
          <h2 className="mt-1.5 font-display text-[21px] font-semibold leading-tight">
            {current.title}
          </h2>
          <p className="mt-1.5 text-[13px] leading-snug text-muted">{current.body}</p>
          <div className="mt-4 flex items-center gap-2">
            <CtaButton onClick={advance} className="flex-1 py-2.5 text-[13px]">
              {lastStep ? "Let's go" : 'Next'}
            </CtaButton>
            {!lastStep && (
              <button
                type="button"
                onClick={onDone}
                className="min-h-11 shrink-0 rounded-full border border-line px-4 text-[12px] font-semibold text-muted transition-colors hover:text-text"
              >
                Skip
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
