import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { TmdbResult } from '../lib/api'
import { PosterImage, Chevron } from './ui'

/** A search hit or a mixed row says which side of TMDB it is from; a plain row need not. */
type ShelfItem = TmdbResult & { mediaType?: 'movie' | 'tv' }

interface PosterStripProps<T extends ShelfItem> {
  items: T[]
  onPick: (item: T) => void
  /** The page's first row: the posters stand half as tall again. */
  lead?: boolean
  /** The scroller, for StripArrows. */
  strip?: RefObject<HTMLDivElement | null>
  /** Where the row was left, and where to note it when it moves. */
  startAt?: number
  onMoved?: (left: number) => void
}

/** Posters edge to edge, the last one cut by the page, so it reads as a row that goes on. */
export function PosterStrip<T extends ShelfItem>({ items, onPick, lead = false, strip, startAt = 0, onMoved }: PosterStripProps<T>) {
  const own = useRef<HTMLDivElement>(null)
  const scroller = strip ?? own
  useLayoutEffect(() => {
    if (startAt > 0 && scroller.current) scroller.current.scrollLeft = startAt
    // where it starts is read once; after that the row is the reader's
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div
      ref={scroller}
      onScroll={onMoved && ((e) => onMoved(e.currentTarget.scrollLeft))}
      className="bleed-x flex snap-x snap-proximity gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {items.map((item) => (
        <button
          key={`${item.mediaType ?? ''}:${item.tmdbId}:${item.name}`}
          type="button"
          onClick={() => onPick(item)}
          // a poster is a picture of its own name; the words are for the ears
          aria-label={item.year ? `${item.name}, ${item.year}` : item.name}
          // two of the large ones end where three of the others do
          className={`mp-poster-button shrink-0 snap-start ${lead ? 'w-[44.5%]' : 'w-[29.5%]'}`}
        >
          <PosterImage named path={item.posterPath} name={item.name} size={lead ? 'w500' : 'w342'} className="aspect-[2/3] w-full" />
        </button>
      ))}
    </div>
  )
}

/**
 * Touch keeps its natural swipe; these are for a mouse or a keyboard, and only
 * show where there is one.
 */
export function StripArrows({
  strip,
  of,
  count,
  className = '',
}: {
  strip: RefObject<HTMLDivElement | null>
  /** What the row holds, for the accessible names. */
  of: string
  /** How many posters are in it: a row that grew has to be measured again. */
  count: number
  className?: string
}) {
  const [edges, setEdges] = useState({ previous: false, next: false })
  useEffect(() => {
    const element = strip.current
    if (!element) return
    const update = () => {
      const previous = element.scrollLeft > 4
      const next = element.scrollLeft + element.clientWidth < element.scrollWidth - 4
      setEdges((old) => (old.previous === previous && old.next === next ? old : { previous, next }))
    }
    update()
    const resize = new ResizeObserver(update)
    resize.observe(element)
    element.addEventListener('scroll', update, { passive: true })
    return () => {
      resize.disconnect()
      element.removeEventListener('scroll', update)
    }
  }, [strip, count])
  function move(direction: number) {
    const element = strip.current
    if (!element) return
    element.scrollBy({
      left: direction * Math.max(116, element.clientWidth * 0.8),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }
  if (!edges.previous && !edges.next) return null
  return (
    <div className={`hidden shrink-0 [@media(hover:hover)]:flex ${className}`}>
      {([-1, 1] as const).map((direction) => (
        <button
          key={direction}
          type="button"
          onClick={() => move(direction)}
          aria-label={`${direction < 0 ? 'Previous' : 'More'} titles in ${of}`}
          disabled={direction < 0 ? !edges.previous : !edges.next}
          className="grid h-11 w-11 place-items-center disabled:opacity-30"
        >
          <span className={direction < 0 ? 'rotate-90' : '-rotate-90'}>
            <Chevron />
          </span>
        </button>
      ))}
    </div>
  )
}

interface PosterShelfProps<T extends ShelfItem> extends Omit<PosterStripProps<T>, 'strip'> {
  heading: string
}

/** A row of posters under its name. */
export function PosterShelf<T extends ShelfItem>({ heading, items, ...row }: PosterShelfProps<T>) {
  const id = useId()
  const strip = useRef<HTMLDivElement>(null)
  if (items.length === 0) return null
  return (
    <section aria-labelledby={id}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 id={id} className="t-h2 min-w-0 break-words">
          {heading}
        </h2>
        <StripArrows strip={strip} of={heading} count={items.length} className="-my-2" />
      </div>
      <PosterStrip items={items} strip={strip} {...row} />
    </section>
  )
}
