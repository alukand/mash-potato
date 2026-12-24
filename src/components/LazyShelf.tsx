import { useEffect, useRef, useState } from 'react'
import type { TmdbResult } from '../lib/api'
import { PosterShelf } from './PosterShelf'
import { Problem } from './ui'

/**
 * An open shelf that waits to fetch until it is near the screen. An empty one
 * collapses; until it answers, the placeholder holds its height so the page
 * does not jump. `known` rows (Discover's memory) are on screen from the first
 * render and are not fetched again.
 *
 * A load that fails says so under the shelf's own name. With the catalogue out
 * of reach every shelf fails at once, so the first one speaks for the page
 * (`onRetry` starts them all again) and the rest stay `quiet`.
 */
export function LazyShelf({
  heading,
  lead = false,
  eager = false,
  load,
  onPick,
  known,
  onLoaded,
  onFailed,
  onRetry,
  quiet = false,
  startAt,
  onMoved,
}: {
  heading: string
  /** The page's first shelf, with larger posters. */
  lead?: boolean
  eager?: boolean
  load: () => Promise<TmdbResult[]>
  onPick: (item: TmdbResult) => void
  known?: TmdbResult[]
  onLoaded?: (items: TmdbResult[]) => void
  onFailed?: () => void
  /** Instead of only loading this shelf again. */
  onRetry?: () => void
  /** Another shelf is already saying what went wrong. */
  quiet?: boolean
  startAt?: number
  onMoved?: (left: number) => void
}) {
  const [items, setItems] = useState<TmdbResult[] | undefined>(known)
  const [visible, setVisible] = useState(eager || known !== undefined)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const hostRef = useRef<HTMLDivElement | null>(null)

  // Visibility via a direct rect check on scroll/resize (not
  // IntersectionObserver or rAF: parked webviews can starve both, and a
  // shelf that never loads is a broken page). Listeners detach the moment
  // the shelf goes visible.
  useEffect(() => {
    if (visible) return
    const el = hostRef.current
    if (!el) {
      setVisible(true)
      return
    }
    const check = () => {
      const r = el.getBoundingClientRect()
      if (r.top < window.innerHeight + 700 && r.bottom > -700) setVisible(true)
    }
    check()
    window.addEventListener('scroll', check, { passive: true, capture: true })
    window.addEventListener('resize', check, { passive: true })
    return () => {
      window.removeEventListener('scroll', check, { capture: true })
      window.removeEventListener('resize', check)
    }
  }, [visible])

  useEffect(() => {
    // known rows are on screen already
    if (!visible || items !== undefined) return
    let cancelled = false
    load()
      .then((r) => {
        if (cancelled) return
        setItems(r)
        onLoaded?.(r)
      })
      .catch(() => {
        if (cancelled) return
        setFailed(true)
        onFailed?.()
      })
    return () => {
      cancelled = true
    }
    // load is stable per mount (shelves remount by key on filter change)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, attempt])

  if (items?.length === 0 || (failed && quiet)) return null
  if (items) {
    return (
      <div className="mp-rise">
        <PosterShelf heading={heading} items={items} onPick={onPick} lead={lead} startAt={startAt} onMoved={onMoved} />
      </div>
    )
  }
  if (failed) {
    return (
      <section>
        <h2 className="t-h2 mb-3">{heading}</h2>
        <Problem
          className="bleed-x"
          onRetry={
            onRetry ??
            (() => {
              setFailed(false)
              setAttempt((n) => n + 1)
            })
          }
        >
          Could not reach the catalogue.
        </Problem>
      </section>
    )
  }
  return (
    <div ref={hostRef} aria-hidden>
      <p className="t-h2 mb-3">{heading}</p>
      <StripSkeleton lead={lead} still={!visible} />
    </div>
  )
}

/** Where a row of posters is about to stand. */
export function StripSkeleton({ lead = false, still = false }: { lead?: boolean; still?: boolean }) {
  return (
    <div aria-hidden className="bleed-x flex gap-0.5 overflow-hidden">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className={`aspect-[2/3] shrink-0 ${lead ? 'w-[44.5%]' : 'w-[29.5%]'} ${still ? 'bg-surface' : 'mp-skeleton'}`} />
      ))}
    </div>
  )
}
