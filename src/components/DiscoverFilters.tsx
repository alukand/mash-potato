import { useEffect, useId, useState } from 'react'
import type { ReactNode } from 'react'
import { posterUrl, searchPeople } from '../lib/api'
import type { TmdbGenre, TmdbPerson } from '../lib/api'
import { initialOf } from '../lib/palette'
import { servicesFor, streamingPhrase } from '../lib/streaming'
import type { StreamingFilter, StreamingPrefs, StreamingService } from '../lib/streaming'
import { genreWord } from '../lib/discoverShelves'
import type { Kind } from '../lib/discoverShelves'
import { Sheet, SheetHead } from './Sheet'
import { Action, CheckIcon, Chevron, Chip, CloseIcon, CtaButton, JustWatchCredit, Problem, fieldClass } from './ui'

/** The sheet's own fields: full-width bands, their words the size of a row's. */
const bigField = `${fieldClass} !min-h-16 !px-5 !text-[19px]`

interface DiscoverFiltersProps {
  kind: Kind
  genres: TmdbGenre[]
  genreIds: number[]
  onGenre: (id: number) => void
  person: TmdbPerson | null
  onPerson: (person: TmdbPerson | null) => void
  year: string
  onYear: (year: string) => void
  /** Something is typed that is not a year yet. */
  yearUnclear: boolean
  /** The region's services: null while they load, [] when there is no list. */
  services: StreamingService[] | null
  prefs: StreamingPrefs
  onPrefs: (next: StreamingPrefs) => void
  /** What the picks filter by right now, if anything. */
  streaming: StreamingFilter | null
  /** How many filters are on. */
  count: number
  onClear: () => void
  /** How many titles fit, only when that is all of them and not a first page. */
  found: number | null
  onClose: () => void
}

/**
 * Discover's filters. The page behind keeps up with every tap, so the band at
 * the foot only has to get out of its way.
 */
export function DiscoverFilters({
  kind,
  genres,
  genreIds,
  onGenre,
  person,
  onPerson,
  year,
  onYear,
  yearUnclear,
  services,
  prefs,
  onPrefs,
  streaming,
  count,
  onClear,
  found,
  onClose,
}: DiscoverFiltersProps) {
  const id = useId()
  return (
    <Sheet label="Filters" onClose={onClose} className="!pb-0">
      <SheetHead
        note={
          // one line high either way, so the first tap does not move the page
          <span className="-mb-2 -mt-1.5 flex min-h-11 items-center gap-4">
            {count > 0 ? (
              <>
                {count} on
                <button type="button" onClick={onClear} className="min-h-11 font-bold text-text underline decoration-2 underline-offset-4">
                  Clear all
                </button>
              </>
            ) : (
              'Pick as many as you like.'
            )}
          </span>
        }
      >
        Filters
      </SheetHead>

      <div className="flex flex-col gap-9">
        {genres.length > 0 && (
          <Part name="Genre">
            <div className="bleed-x flex flex-wrap gap-0.5">
              {genres.map((g) => (
                <Chip key={g.id} on={genreIds.includes(g.id)} onClick={() => onGenre(g.id)} className="!min-h-12 flex-auto !pl-5 !pr-2.5">
                  {genreWord(g.name)}
                </Chip>
              ))}
              {/* takes up what is left of the last line, so its words keep their size */}
              <span aria-hidden className="flex-[999] bg-surface" />
            </div>
          </Part>
        )}

        {services && services.length > 0 && (
          <Part name="Where to watch">
            <Services services={services} prefs={prefs} onPrefs={onPrefs} streaming={streaming} />
          </Part>
        )}

        <Part name="Actor or director" id={`${id}-person`}>
          {person ? (
            <>
              <div className="bleed-x flex items-center bg-surface">
                <PersonWords person={person} className="px-5 py-2.5" />
                <button type="button" onClick={() => onPerson(null)} aria-label={`Take off ${person.name}`} className="grid h-16 w-16 shrink-0 place-items-center">
                  <CloseIcon />
                </button>
              </div>
              <p className="t-small mt-2.5 text-muted">
                {kind === 'tv' ? 'People are listed for films only, and you are looking at shows.' : 'This looks through films only.'}
              </p>
            </>
          ) : (
            <PersonSearch labelledBy={`${id}-person`} onPick={onPerson} />
          )}
        </Part>

        <Part name="Year" id={`${id}-year`}>
          <div className="bleed-x">
            <input
              type="number"
              inputMode="numeric"
              min={1870}
              max={2100}
              placeholder="Any year"
              aria-labelledby={`${id}-year`}
              aria-describedby={yearUnclear ? `${id}-year-hint` : undefined}
              value={year}
              onChange={(e) => onYear(e.target.value)}
              className={bigField}
            />
          </div>
          {yearUnclear && (
            <p id={`${id}-year-hint`} className="t-small mt-2.5 text-muted">
              All four digits, like 2014.
            </p>
          )}
        </Part>
      </div>

      {/* Sheet closes on anything inside this (its own way out, with the motion) */}
      <div data-sheet-close className="mp-last bleed-x sticky bottom-0 z-10 mt-9">
        <CtaButton>
          <span className="min-w-0">{count > 0 ? 'Show what fits' : 'Show everything'}</span>
          {found !== null && (
            <span className="t-row shrink-0">{found === 1 ? '1 title' : `${found} titles`}</span>
          )}
        </CtaButton>
      </div>
    </Sheet>
  )
}

function Part({ name, id, children }: { name: string; id?: string; children: ReactNode }) {
  return (
    <section>
      <h3 id={id} className="t-h3 mb-3">
        {name}
      </h3>
      {children}
    </section>
  )
}

/**
 * The services you have, as a wall of their own marks. Until you pick, all of
 * them are in colour; after that only yours are, with a light block under each.
 */
function Services({
  services,
  prefs,
  onPrefs,
  streaming,
}: {
  services: StreamingService[]
  prefs: StreamingPrefs
  onPrefs: (next: StreamingPrefs) => void
  streaming: StreamingFilter | null
}) {
  const [more, setMore] = useState(false)
  // servicesFor puts a picked service in the first group. Going by the picks as
  // they stood keeps the wall still while you tap; it is sorted out next time.
  const [settled, setSettled] = useState(prefs)
  const { mode } = prefs
  const picked = prefs[mode]
  const wall = servicesFor(services, mode, settled[mode])
  const anyOn = streaming !== null

  function toggle(id: number) {
    const next = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]
    onPrefs(mode === 'stream' ? { ...prefs, stream: next } : { ...prefs, rent_buy: next })
  }

  return (
    <>
      <div role="group" aria-label="Stream, or rent and buy" className="bleed-x mb-0.5 flex bg-surface">
        {(
          [
            ['stream', 'Stream'],
            ['rent_buy', 'Rent or buy'],
          ] as const
        ).map(([value, label]) => (
          <Chip key={value} on={mode === value} onClick={() => onPrefs({ ...prefs, mode: value })} className="!min-h-12 !px-5">
            {label}
          </Chip>
        ))}
      </div>
      <ul className="bleed-x grid grid-cols-6 gap-0.5">
        {[...wall.main, ...(more ? wall.more : [])].map((s) => {
          const on = picked.includes(s.id)
          return (
            <li key={s.id}>
              <button
                type="button"
                aria-pressed={on}
                aria-label={s.name}
                title={s.name}
                onClick={() => toggle(s.id)}
                className="relative block aspect-square w-full overflow-hidden bg-surface"
              >
                {s.logoPath ? (
                  <img
                    src={posterUrl(s.logoPath, 'w185')}
                    alt=""
                    loading="lazy"
                    draggable={false}
                    className={`h-full w-full object-cover transition-[filter] duration-200 ${anyOn && !on ? 'brightness-[.38] grayscale' : ''}`}
                  />
                ) : (
                  <span className="t-h2">{initialOf(s.name)}</span>
                )}
                {on && (
                  <span aria-hidden className="absolute inset-x-0 bottom-0 grid h-6 place-items-center bg-accent text-on-accent">
                    <CheckIcon size={18} />
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
      {/* names what is lit: two services can wear nearly the same mark */}
      <p className="t-small mt-2.5 text-muted">
        {streaming
          ? `Only what you can ${streamingPhrase(streaming, services)}.`
          : mode === 'stream'
            ? 'Tap the ones you have.'
            : 'Tap where you rent or buy.'}
      </p>
      {wall.more.length > 0 && (
        <Action
          expanded={more}
          icon={<Chevron open={more} />}
          onClick={() => {
            setMore(!more)
            // a pick from the longer list has to outlive it
            setSettled(prefs)
          }}
        >
          {more ? 'Fewer services' : 'More services'}
        </Action>
      )}
      <JustWatchCredit className={wall.more.length > 0 ? '' : 'mt-2.5'} />
    </>
  )
}

function PersonSearch({ labelledBy, onPick }: { labelledBy: string; onPick: (person: TmdbPerson) => void }) {
  const [query, setQuery] = useState('')
  /** Null until a search has answered. */
  const [people, setPeople] = useState<TmdbPerson[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    setFailed(false)
    const q = query.trim()
    if (q.length < 2) {
      setPeople(null)
      return
    }
    let stale = false
    const t = setTimeout(() => {
      searchPeople(q)
        .then((p) => !stale && setPeople(p))
        .catch(() => {
          if (stale) return
          setPeople(null)
          setFailed(true)
        })
    }, 350)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [query, attempt])

  return (
    <div className="bleed-x">
      <input
        type="text"
        maxLength={100}
        autoComplete="off"
        placeholder="A name, like Greta Gerwig"
        aria-labelledby={labelledBy}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        // the names come up under the field: leave them the room, above a keyboard
        onFocus={(e) => e.currentTarget.closest('section')?.scrollIntoView({ block: 'start' })}
        className={bigField}
      />
      {failed && <Problem onRetry={() => setAttempt((n) => n + 1)}>Could not look that name up.</Problem>}
      {people?.length === 0 && <p className="t-small mt-2.5 px-5 text-muted">No one by that name. Try it with fewer letters.</p>}
      {people && people.length > 0 && (
        <ul className="mt-0.5 flex flex-col gap-0.5">
          {people.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p)} className="flex w-full bg-surface px-5 py-2.5 text-left active:bg-surface-2">
                <PersonWords person={p} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function PersonWords({ person, className = '' }: { person: TmdbPerson; className?: string }) {
  return (
    <span className={`flex min-w-0 flex-1 items-center gap-3.5 ${className}`}>
      {person.profilePath ? (
        <img src={posterUrl(person.profilePath, 'w185')} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover object-top" />
      ) : (
        <span aria-hidden className="t-h3 grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-2">
          {initialOf(person.name)}
        </span>
      )}
      <span className="min-w-0">
        <span className="t-row block break-words">{person.name}</span>
        {person.department && <span className="t-small block text-muted">Known for {person.department.toLowerCase().replace(' & ', ' and ')}</span>}
      </span>
    </span>
  )
}
