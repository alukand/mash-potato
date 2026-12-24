import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { TaggedResult } from '../hooks/useTmdbSearch'
import type { TmdbResult } from '../lib/api'
import { mix } from '../lib/discoverShelves'
import type { Shelf, ShelfRow } from '../lib/discoverShelves'
import { holdInPlace } from '../lib/holdInPlace'
import { StripSkeleton } from './LazyShelf'
import { PosterStrip, StripArrows } from './PosterShelf'
import { Action, Chevron, Problem } from './ui'

/** How many lines stand before "And 13 more": about one screen of them. */
const FIRST = 12

/** What a shelf's rows come to, once they are known. */
export interface RowSource {
  /** Rows already in hand, so a line comes back open with its posters in place. */
  known: (row: ShelfRow) => TmdbResult[] | undefined
  load: (row: ShelfRow) => Promise<TmdbResult[]>
}

interface BrowseMoreProps extends RowSource {
  shelves: Shelf[]
  /** The line that is open, or null. */
  open: string | null
  onOpen: (key: string | null) => void
  /** Every line is out, not only the first of them. */
  all: boolean
  onAll: () => void
  onPick: (item: TaggedResult) => void
  /** Where an open row was left, and where to note it. */
  offsetOf: (key: string) => number
  onMoved: (key: string, left: number) => void
}

/**
 * The rest of the shelves as a programme: a line of big type each, and the
 * posters open under the words, one line at a time. Nothing is asked for until
 * its line is tapped.
 */
export function BrowseMore({ shelves, open, onOpen, all, onAll, known, load, onPick, offsetOf, onMoved }: BrowseMoreProps) {
  const id = useId()
  const lines = useRef(new Map<string, HTMLLIElement>())
  const tapped = useRef<{ key: string; top: number } | null>(null)

  function tap(key: string) {
    const line = lines.current.get(key)
    tapped.current = line ? { key, top: line.getBoundingClientRect().top } : null
    onOpen(open === key ? null : key)
  }

  useLayoutEffect(() => {
    const held = tapped.current
    tapped.current = null
    const line = held ? lines.current.get(held.key) : undefined
    if (held && line) holdInPlace(line, held.top, open === held.key)
  }, [open])

  // "And 13 more" is gone once it is pressed: the first line it brought out
  // takes over from it, for a keyboard and for a screen reader.
  const unfolding = useRef(false)
  useLayoutEffect(() => {
    if (!all || !unfolding.current) return
    unfolding.current = false
    lines.current.get(shelves[FIRST]?.key)?.querySelector('button')?.focus({ preventScroll: true })
    // read as it stood when the rest came out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all])

  if (shelves.length === 0) return null
  // no fold for the sake of two or three
  const shown = all || shelves.length <= FIRST + 3 ? shelves : shelves.slice(0, FIRST)
  return (
    <section aria-labelledby={`${id}-name`}>
      <h2 id={`${id}-name`} className="t-h1 mb-3">
        More to browse
      </h2>
      {/* The layout effect above does the anchoring, in every browser alike. */}
      <ul className="bleed-x [overflow-anchor:none]">
        {shown.map((shelf) => (
          <li
            key={shelf.key}
            ref={(el) => {
              if (el) lines.current.set(shelf.key, el)
              else lines.current.delete(shelf.key)
            }}
          >
            <Line
              shelf={shelf}
              open={open === shelf.key}
              onTap={() => tap(shelf.key)}
              known={known}
              load={load}
              onPick={onPick}
              startAt={offsetOf(shelf.key)}
              onMoved={(left) => onMoved(shelf.key, left)}
            />
          </li>
        ))}
      </ul>
      {shown.length < shelves.length && (
        <Action
          icon={<Chevron size={26} />}
          onClick={() => {
            unfolding.current = true
            onAll()
          }}
        >
          And {shelves.length - shown.length} more
        </Action>
      )}
    </section>
  )
}

function Line({
  shelf,
  open,
  onTap,
  ...rows
}: RowSource & {
  shelf: Shelf
  open: boolean
  onTap: () => void
  onPick: (item: TaggedResult) => void
  startAt: number
  onMoved: (left: number) => void
}) {
  const id = useId()
  const strip = useRef<HTMLDivElement>(null)
  const [count, setCount] = useState(0)
  return (
    <>
      <div className="relative">
        <h3>
          <button
            type="button"
            onClick={onTap}
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            className="mp-row t-h2 flex min-h-[52px] w-full items-center justify-between gap-4 px-5 py-2 text-left"
            style={{ fontSize: 32 }}
          >
            <span className="min-w-0 break-words">{shelf.name}</span>
            <Chevron open={open} size={26} />
          </button>
        </h3>
        {open && count > 0 && (
          <StripArrows strip={strip} of={shelf.name} count={count} className="absolute right-14 top-1" />
        )}
      </div>
      {open && (
        <div id={id} className="px-5 pb-4 pt-1">
          <OpenRow key={shelf.rows.map((r) => r.key).join()} shelf={shelf} strip={strip} onCount={setCount} {...rows} />
        </div>
      )}
    </>
  )
}

/** The posters of one open line. A mixed line shows whichever side answered. */
function OpenRow({
  shelf,
  strip,
  onCount,
  known,
  load,
  onPick,
  startAt,
  onMoved,
}: RowSource & {
  shelf: Shelf
  strip: RefObject<HTMLDivElement | null>
  onCount: (count: number) => void
  onPick: (item: TaggedResult) => void
  startAt: number
  onMoved: (left: number) => void
}) {
  const [items, setItems] = useState<TaggedResult[] | null>(() => {
    const have = shelf.rows.map((row) => tagged(row, known(row)))
    return have.every((list) => list !== null) ? mix(have as TaggedResult[][]) : null
  })
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (items !== null) return
    let cancelled = false
    void Promise.all(shelf.rows.map((row) => load(row).then((list) => tagged(row, list)).catch(() => null))).then((lists) => {
      if (cancelled) return
      const came = lists.filter((list) => list !== null)
      if (came.length === 0) setFailed(true)
      // one side out of reach still shows the other
      else setItems(mix(came))
    })
    return () => {
      cancelled = true
    }
    // the line is keyed by its rows, so they are the same for as long as it is here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])

  const count = items?.length ?? 0
  useEffect(() => onCount(count), [count, onCount])

  if (failed) {
    return (
      <Problem
        className="bleed-x"
        onRetry={() => {
          setFailed(false)
          setAttempt((n) => n + 1)
        }}
      >
        Could not reach the catalogue.
      </Problem>
    )
  }
  if (items === null) {
    return (
      <div role="status">
        <span className="sr-only">Getting the posters</span>
        <StripSkeleton />
      </div>
    )
  }
  if (items.length === 0) return <p className="t-body text-muted">Nothing here right now.</p>
  return (
    <div className="mp-rise">
      <PosterStrip items={items} onPick={onPick} strip={strip} startAt={startAt} onMoved={onMoved} />
    </div>
  )
}

function tagged(row: ShelfRow, items: TmdbResult[] | undefined): TaggedResult[] | null {
  return items ? items.map((item) => ({ ...item, mediaType: row.media })) : null
}
