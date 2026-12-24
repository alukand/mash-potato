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
    title: 'Home is what is next.',
    body: 'The round that needs you, the last night you had, and what to put on after.',
  },
  {
    tab: 'discover',
    anchor: 'tab-discover',
    title: 'Discover finds a film.',
    body: 'Search films and shows together, or start from something you loved.',
  },
  {
    tab: 'rate',
    anchor: 'tab-rate',
    title: 'Groups is movie night.',
    body: 'Pick a film. Everyone scores it blind. Then all the numbers come out at once.',
  },
  {
    tab: 'rate',
    anchor: 'settings',
    title: 'Settings are up here.',
    body: 'How your group scores, and who is in it.',
  },
  {
    tab: 'messages',
    anchor: 'tab-messages',
    title: 'Messages keeps the argument going.',
    body: 'Every group has a chat, and you can write to anyone you share a group with.',
  },
  {
    tab: 'profile',
    anchor: 'tab-profile',
    title: 'And this is you.',
    body: 'Your scores, your lists, your friends, and what counts for you.',
  },
]

interface FirstRunTourProps {
  /** The tour drives the active tab so each step shows its real screen. */
  onStep: (tab: TabId) => void
  onDone: () => void
}

/** Where the card can sit without covering the thing we're pointing at. */
type Rect = { top: number; left: number; width: number; height: number }

/** Room around the target. A tab is already a full block, so it gets none. */
const padOf = (anchor: string) => (anchor.startsWith('tab-') ? 0 : 6)

/** A step's target as it sits on screen right now, or null if it is not there. */
function anchorRect(anchor: string): Rect | null {
  const r = document.querySelector<HTMLElement>(`[data-tour="${anchor}"]`)?.getBoundingClientRect()
  return r && r.width > 0 && r.height > 0
    ? { top: r.top, left: r.left, width: r.width, height: r.height }
    : null
}

/**
 * The walkthrough, replayed from You: the lights go down on the app, the thing
 * each step is about stays lit, and a sentence says what it is for.
 */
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

  const pad = padOf(current.anchor)
  // Keep the words clear of the hole: under it when the target is up top,
  // above the tabs otherwise.
  const place =
    rect !== null && rect.top < window.innerHeight / 2
      ? { top: rect.top + rect.height + pad + 14 }
      : { bottom: 'calc(env(safe-area-inset-bottom) + 76px)' }

  return (
    <>
      {/* Takes every tap that is not on the words: the screen behind is there
          to look at, and opening something on it would leave the tour
          narrating a page that is gone. It and the dark share the tab bar's
          layer and win the tie by mounting after it, so the tabs go dark too,
          all but the one being talked about. */}
      <div aria-hidden className="fixed inset-0 z-20" />

      {rect ? (
        // The cutout: a transparent box at the target with a huge shadow
        // spread, so everything EXCEPT the target goes dark.
        <div
          aria-hidden
          className="mp-spot pointer-events-none fixed z-20"
          style={{
            top: rect.top - pad,
            left: rect.left - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
          }}
        />
      ) : (
        <div className="fixed inset-0 z-20 bg-ink opacity-80" aria-hidden />
      )}

      <div className="fixed inset-x-0 z-20 mx-auto max-w-[480px]" style={place}>
        <div key={step} role="dialog" aria-label={current.title} className="mp-rise mp-up bg-bg pt-5 text-text">
          <div className="px-5 pb-5">
            <div className="flex items-start justify-between gap-4">
              <h2 className="t-h2 min-w-0">{current.title}</h2>
              <span className="t-row shrink-0 pt-1.5">
                {step + 1 - skipped} of {TOUR_STEPS.length - skipped}
              </span>
            </div>
            <p className="t-body mt-2">{current.body}</p>
          </div>
          <div className="flex gap-0.5">
            {!lastStep && (
              <CtaButton tone="quiet" onClick={onDone}>
                Skip
              </CtaButton>
            )}
            <CtaButton arrow onClick={advance}>
              {lastStep ? 'Off you go' : 'Next'}
            </CtaButton>
          </div>
        </div>
      </div>
    </>
  )
}
