import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  fetchBrowse,
  fetchDiscover,
  fetchGenres,
  fetchMyGlobalRatings,
  fetchMyReviewedTitles,
  fetchRecommendations,
  fetchShelf,
  fetchStreamingServices,
} from '../lib/api'
import type { TmdbGenre, TmdbPerson, TmdbResult } from '../lib/api'
import { useTmdbSearch } from '../hooks/useTmdbSearch'
import type { TaggedResult } from '../hooks/useTmdbSearch'
import {
  NO_STREAMING,
  parseStreamingPrefs,
  serviceNames,
  streamingFilterOf,
  streamingKey,
  streamingPhrase,
} from '../lib/streaming'
import type { StreamingPrefs, StreamingService } from '../lib/streaming'
import { BrowseMore } from '../components/BrowseMore'
import { DiscoverFilters } from '../components/DiscoverFilters'
import { genreWord, lineup, mix, moreLike } from '../lib/discoverShelves'
import type { Kind, Shelf, ShelfRow } from '../lib/discoverShelves'
import { LazyShelf } from '../components/LazyShelf'
import { PosterGrid } from '../components/PosterGrid'
import { SearchBand } from '../components/SearchBand'
import { Sticker } from '../components/Sticker'
import { TitleRow } from '../components/TitleRow'
import { Chip, CloseIcon, CtaButton, JustWatchCredit, Problem, ProviderLogo } from '../components/ui'

interface DiscoverScreenProps {
  /** null = signed out. Browsing is public; only the "Because you rated"
   *  seeds need an account (guideline 5.1.1(v)). */
  userId: string | null
  onOpenTitle: (tmdbId: number, mediaType: 'movie' | 'tv') => void
}

const MEDIA_KEY = 'mp.discoverMedia'
const STREAMING_KEY = 'mp.discoverStreaming'

const KINDS: [Kind, string][] = [
  ['both', 'All'],
  ['movie', 'Films'],
  ['tv', 'Shows'],
]
const WORD: Record<Kind, string> = { both: 'film or show', movie: 'film', tv: 'show' }

// Anime is not a TMDB genre: the chip is synthetic (negative id) and expands
// to Animation (16) + Japanese original language in the discover query.
const ANIME_CHIP_ID = -16

// TMDB keeps separate genre lists for films and shows, and three TV genres
// are combos of film ones. On All the film chips stand in for them: the combos
// stay off the chip list, and the show half of a query swaps each of these
// film ids for its combo.
const TV_TWIN = new Map<number, number>([
  [28, 10759], // Action -> Action & Adventure
  [12, 10759], // Adventure -> Action & Adventure
  [878, 10765], // Science Fiction -> Sci-Fi & Fantasy
  [14, 10765], // Fantasy -> Sci-Fi & Fantasy
  [10752, 10768], // War -> War & Politics
])
const TV_COMBOS = new Set(TV_TWIN.values())

/** A full page from TMDB: a list this long may go on, so it is not a count. */
const TMDB_PAGE = 20

// The picked genres as one side of TMDB knows them, or null when that side
// has no word for one of them: TMDB ANDs genres, so it could match nothing.
// `known` is that side's own catalogue; until it loads nothing is ruled out.
function sideGenres(
  picked: number[],
  side: 'movie' | 'tv',
  known: Set<number> | undefined,
): number[] | null {
  const ids: number[] = []
  for (const id of picked) {
    const own = side === 'tv' && !known?.has(id) ? (TV_TWIN.get(id) ?? id) : id
    if (known && !known.has(own)) return null
    if (!ids.includes(own)) ids.push(own)
  }
  return ids
}

/** One row of posters, whichever way it is asked for. Rows load when shown and cache in api.ts. */
function fetchRow({ recipe, media }: ShelfRow): Promise<TmdbResult[]> {
  switch (recipe.kind) {
    case 'browse':
      return fetchBrowse(recipe.feed, media)
    case 'discover':
      return fetchShelf(recipe.filters, media)
    case 'like':
      return fetchRecommendations(recipe.tmdbId, media)
  }
}

// ---- what Discover keeps while it is unmounted ------------------------------
// Opening a title swaps the whole tab tree for the title page, and a tab
// change remounts <main> (App.tsx), so this screen unmounts on every round
// trip. App puts the scroll offset back, which only lands if the first render
// after coming back is already the same page. So the search, the filter picks,
// the line that is open and the results on screen wait here: in memory only (a
// reload starts clean), and started over whenever who is signed in changes. It
// holds TMDB catalogue data and filter choices, plus the one thing read from
// the account: which of your own ratings seed the "Because you rated" rows, so
// those rows are already in place when the scroll offset lands.

/** Results, and exactly what they answer (a search, or a set of filters). */
interface Answer {
  key: string
  results: TaggedResult[]
  /** When they were fetched (see MEMO_TTL_MS). */
  at: number
}

interface DiscoverMemo {
  /** The account it belongs to, or 'anon' signed out. */
  owner: string
  query: string
  genreIds: number[]
  person: TmdbPerson | null
  year: string
  /** The genre words, so a filter that is on has its name from the first render. */
  genres: TmdbGenre[]
  /** The region's services, so the first render filters as the last one did. */
  services: StreamingService[] | null
  /** The last finished search. */
  search: Answer | null
  /** The last filtered grid, and whether it is everything that fits. */
  discovery: (Answer & { whole: boolean }) | null
  /** Loaded shelf rows by row key ([] is a row that came back empty). */
  shelves: Map<string, { at: number; items: TmdbResult[] }>
  /** How far along each row was scrolled, by shelf key. */
  offsets: Map<string, number>
  /** The "Because you rated" seeds (your own latest ratings); null = not read yet. */
  seeds: RecSeed[] | null
  /** The line under "More to browse" that is open. */
  openLine: string | null
  /** Every line is out, not only the first of them. */
  allLines: boolean
  /** When Discover was last left. A visit long after starts clean. */
  leftAt: number | null
}

interface RecSeed {
  media: 'movie' | 'tv'
  tmdbId: number
  name: string
}
const seedsKey = (seeds: RecSeed[]) => seeds.map((s) => `${s.media}:${s.tmdbId}`).join(',')

// Anything older than this is fetched again instead of shown: long enough to
// read a title page and come back, short enough that shelves stay current.
const MEMO_TTL_MS = 30 * 60 * 1000
const fresh = (at: number) => Date.now() - at < MEMO_TTL_MS

const emptyMemo = (owner: string): DiscoverMemo => ({
  owner,
  query: '',
  genreIds: [],
  person: null,
  year: '',
  genres: [],
  services: null,
  search: null,
  discovery: null,
  shelves: new Map(),
  offsets: new Map(),
  seeds: null,
  openLine: null,
  allLines: false,
  leftAt: null,
})

let discoverMemo = emptyMemo('anon')

/**
 * The memo for whoever is browsing. Another account starts from nothing, and
 * so does a visit long after the last one: a search left behind this morning
 * is not where Discover should open tonight.
 */
function memoFor(userId: string | null): DiscoverMemo {
  const owner = userId ?? 'anon'
  const stale = discoverMemo.leftAt !== null && !fresh(discoverMemo.leftAt)
  if (discoverMemo.owner !== owner || stale) discoverMemo = emptyMemo(owner)
  return discoverMemo
}

/** One filter that is on, as a chip that takes it off. */
interface On {
  key: string
  label: string
  service?: StreamingService
  /** Absent while its name is still on the way. */
  off?: () => void
}

// Discover: one search for films AND shows, a choice of either, filters in a
// sheet, a few open shelves and a line for each of the rest. Where to watch
// narrows all of it: search, the filtered grid and the shelves. Every result
// opens that title's page.
export function DiscoverScreen({ userId, onOpenTitle }: DiscoverScreenProps) {
  // What the last visit left behind (the memo above); a different account,
  // or signing out, starts from nothing. Read once per account, at mount: its
  // age is judged when you arrive, not while you are here.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const memo = useMemo(() => memoFor(userId), [userId])
  useEffect(
    () => () => {
      memo.leftAt = Date.now()
    },
    [memo],
  )
  const [query, setQuery] = useState(memo.query)
  // The choice of kind persists: coming back lands where you were browsing.
  const [kind, setKindState] = useState<Kind>(() => {
    try {
      const v = localStorage.getItem(MEDIA_KEY)
      return v === 'movie' || v === 'tv' ? v : 'both'
    } catch {
      return 'both'
    }
  })
  const setKind = (next: Kind) => {
    setKindState(next)
    try {
      localStorage.setItem(MEDIA_KEY, next)
    } catch {
      // ignore
    }
  }
  // Where to watch persists too (your services rarely change); each mode
  // keeps its own picks. streamingFilterOf decides what actually filters:
  // the stored picks while the region's list loads, the ones it lists once
  // it's in, and nothing when there is no list.
  const [streamingPrefs, setStreamingPrefsState] = useState<StreamingPrefs>(() => {
    try {
      return parseStreamingPrefs(localStorage.getItem(STREAMING_KEY))
    } catch {
      return NO_STREAMING
    }
  })
  const setStreamingPrefs = (next: StreamingPrefs) => {
    setStreamingPrefsState(next)
    try {
      localStorage.setItem(STREAMING_KEY, JSON.stringify(next))
    } catch {
      // ignore
    }
  }
  // The region's services: null until in, [] when tmdb-search has no list.
  const [services, setServices] = useState<StreamingService[] | null>(memo.services)
  const streaming = streamingFilterOf(streamingPrefs, services)
  const streamKey = streamingKey(streaming)

  // Films and shows share the list on All, so it stops at 24; one side alone
  // shows everything TMDB sent.
  const searchCap = kind === 'both' ? 24 : Infinity
  const searchKey = [query.trim(), kind, streamKey].join('\n')
  // The same search as last time (back from a title): its results are on
  // screen from the first render, with nothing fetched.
  const [searchSeed] = useState(() => {
    const kept = memo.search
    return kept && kept.key === searchKey && fresh(kept.at) ? kept.results : null
  })
  const {
    results,
    searching,
    failed: searchFailed,
    settled: searchSettled,
    retry: retrySearch,
  } = useTmdbSearch(query, kind, true, streaming, searchCap, searchSeed)

  // filters
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [genres, setGenres] = useState<TmdbGenre[]>(memo.genres)
  const [genreIds, setGenreIds] = useState<number[]>(memo.genreIds)
  const [person, setPerson] = useState<TmdbPerson | null>(memo.person)
  const [year, setYear] = useState(memo.year)
  // Each side's own genre ids, for the per-side query (see sideGenres).
  const genreSides = useRef<{ movie?: Set<number>; tv?: Set<number> }>({})

  // The filtered grid, kept with the filters it answers: a grid for other
  // filters never shows, and one that already answers them is not fetched
  // again (back from a title). `missed` marks a side that never replied.
  const [discovery, setDiscovery] = useState<(Answer & { missed: boolean; whole: boolean }) | null>(() =>
    memo.discovery && fresh(memo.discovery.at) ? { ...memo.discovery, missed: false } : null,
  )
  const [discoverAttempt, setDiscoverAttempt] = useState(0)

  // The shelves. "Try again" on the first one bumps the attempt: all of them
  // load afresh, and the genres and services that were out of reach with them.
  const [shelfAttempt, setShelfAttempt] = useState(0)
  /** The first shelf, by key, if it could not load. */
  const [downAt, setDownAt] = useState<string | null>(null)
  const [openLine, setOpenLine] = useState<string | null>(memo.openLine)
  const [allLines, setAllLines] = useState(memo.allLines)

  // "Because you rated {title}" seeds, one per side (your latest rating).
  const [recSeeds, setRecSeeds] = useState<RecSeed[]>(memo.seeds ?? [])
  /** Bumped when a seed turns out to lead nowhere, so the next one is tried. */
  const [, setDeadEnds] = useState(0)

  const yearNum = /^\d{4}$/.test(year) ? Number(year) : undefined
  const yearUnclear = year !== '' && yearNum === undefined
  const genreKey = genreIds.join(',')
  const hasFilters = genreIds.length > 0 || person !== null || yearNum !== undefined
  const textActive = query.trim().length >= 2
  // TMDB's TV discover has no people filter, so a person narrows films only.
  const peopleOnShows = person !== null && kind === 'tv'
  const discoverKey = [kind, genreKey, person?.id ?? '', yearNum ?? '', streamKey].join('|')
  const answer = discovery !== null && discovery.key === discoverKey ? discovery : null

  // What the next mount starts from (see the memo).
  useEffect(() => {
    memo.query = query
    memo.genreIds = genreIds
    memo.person = person
    memo.year = year
    memo.genres = genres
    memo.openLine = openLine
    memo.allLines = allLines
  }, [memo, query, genreIds, person, year, genres, openLine, allLines])
  useEffect(() => {
    if (searchSettled && memo.search?.results !== results) {
      memo.search = { key: searchKey, results, at: Date.now() }
    }
  }, [memo, searchSettled, results, searchKey])

  // Load the genre catalog for the filter chips. TMDB keeps one list per
  // side: each side's own ids are noted for the query (sideGenres), and on
  // All the two merge into one chip list (ids are shared where genres
  // overlap) without the TV combos the film chips stand in for.
  useEffect(() => {
    let cancelled = false
    const want: ('movie' | 'tv')[] = kind === 'both' ? ['movie', 'tv'] : [kind]
    Promise.all(want.map((m) => fetchGenres(m).catch(() => [] as TmdbGenre[])))
      .then((lists) => {
        if (cancelled) return
        want.forEach((m, i) => {
          if (lists[i].length > 0) genreSides.current[m] = new Set(lists[i].map((g) => g.id))
        })
        // The combos only step aside when the film chips are there to stand in.
        const hideCombos = kind === 'both' && lists[0].length > 0
        const byId = new Map<number, TmdbGenre>()
        for (const list of lists) {
          for (const g of list) {
            if (hideCombos && TV_COMBOS.has(g.id)) continue
            byId.set(g.id, byId.get(g.id) ?? g)
          }
        }
        byId.set(ANIME_CHIP_ID, { id: ANIME_CHIP_ID, name: 'Anime' })
        setGenres([...byId.values()].sort((a, b) => a.name.localeCompare(b.name)))
        // Keep the picks that still exist in the new catalog instead of
        // clearing them: switching All -> Films used to silently discard
        // every genre chip the user had selected. A list that failed to load
        // says nothing about the picks, so then they all stay.
        if (lists.every((list) => list.length > 0)) {
          setGenreIds((prev) => prev.filter((id) => byId.has(id)))
        }
      })
      .catch(() => !cancelled && setGenres([]))
    return () => {
      cancelled = true
    }
  }, [kind, shelfAttempt])

  // The region's services, for the sheet and the chips. Without a list (an
  // older tmdb-search) the section stays hidden.
  useEffect(() => {
    let cancelled = false
    fetchStreamingServices()
      .then((list) => {
        if (cancelled) return
        memo.services = list
        setServices(list)
      })
      .catch(() => !cancelled && setServices([]))
    return () => {
      cancelled = true
    }
  }, [memo, shelfAttempt])

  // Run a filtered discovery when filters are set and no text search is active.
  useEffect(() => {
    if (textActive || !hasFilters || peopleOnShows) return
    // The grid in hand already answers these filters (back from a title).
    if (discovery !== null && discovery.key === discoverKey && !discovery.missed) return
    let stale = false
    const t = setTimeout(() => {
      const anime = genreIds.includes(ANIME_CHIP_ID)
      const wanted = genreIds.filter((id) => id > 0)
      // A person narrows films only, so the show half is not asked at all.
      const sides: ('movie' | 'tv')[] = person ? ['movie'] : kind === 'both' ? ['movie', 'tv'] : [kind]
      // A side that never replies counts as missed, not as empty.
      let missed = false
      const requests: Promise<TaggedResult[]>[] = sides.flatMap((m) => {
        const ids = sideGenres(wanted, m, genreSides.current[m])
        // TMDB ANDs genres: a side with no word for one of them matches nothing.
        if (ids === null) return []
        const filters = {
          genreIds: anime && !ids.includes(16) ? [...ids, 16] : ids,
          personId: person?.id,
          year: yearNum,
          language: anime ? 'ja' : undefined,
          streaming: streaming ?? undefined,
        }
        return [
          fetchDiscover(filters, m)
            .then((rs): TaggedResult[] => rs.map((r) => ({ ...r, mediaType: m })))
            .catch((): TaggedResult[] => {
              missed = true
              return []
            }),
        ]
      })
      Promise.all(requests).then((lists) => {
        if (stale) return
        const found = {
          key: discoverKey,
          results: mix(lists),
          at: Date.now(),
          whole: !missed && lists.every((list) => list.length < TMDB_PAGE),
        }
        setDiscovery({ ...found, missed })
        // only a whole answer is worth keeping for the next mount
        if (!missed) memo.discovery = found
      })
    }, 300)
    return () => {
      stale = true
      clearTimeout(t)
    }
    // discoverKey stands for every filter read here; `discovery` is read as
    // it stood, since an answer arriving must not run this again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discoverKey, textActive, hasFilters, discoverAttempt])

  // Resolve the "Because you rated" seeds (latest rating on each side).
  useEffect(() => {
    let cancelled = false
    // The last visit's seeds stay up while they are read again.
    setRecSeeds((prev) =>
      seedsKey(prev) === seedsKey(memo.seeds ?? []) ? prev : (memo.seeds ?? []),
    )
    if (userId === null) return
    Promise.all([
      fetchMyGlobalRatings(userId).catch(() => []),
      fetchMyReviewedTitles(userId).catch(() => []),
    ]).then(([solo, grouped]) => {
      if (cancelled) return
      const all = [...solo, ...grouped]
      const seeds: RecSeed[] = []
      for (const media of ['movie', 'tv'] as const) {
        const pick = all.find((t) => t.mediaType === media && typeof t.tmdbId === 'number')
        if (pick && typeof pick.tmdbId === 'number') {
          seeds.push({ media, tmdbId: pick.tmdbId, name: pick.name })
        }
      }
      memo.seeds = seeds
      // Same seeds as before: keep the rows that are already on screen.
      setRecSeeds((prev) => (seedsKey(prev) === seedsKey(seeds) ? prev : seeds))
    })
    return () => {
      cancelled = true
    }
    // memo follows userId (memoFor)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  const toggleGenre = (id: number) =>
    setGenreIds((prev) => (prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]))

  /** Services taken off, in this mode only: the other one keeps its picks. */
  function dropServices(gone: number[]) {
    const { mode } = streamingPrefs
    const rest = streamingPrefs[mode].filter((id) => !gone.includes(id))
    setStreamingPrefs(mode === 'stream' ? { ...streamingPrefs, stream: rest } : { ...streamingPrefs, rent_buy: rest })
  }

  function clearFilters() {
    setGenreIds([])
    setPerson(null)
    setYear('')
    if (streaming) dropServices(streaming.providerIds)
  }

  function retryDiscovery() {
    setDiscovery(null)
    setDiscoverAttempt((n) => n + 1)
  }

  // A row's place in the memo: its posters if they are known and still fresh,
  // and where to note them once they load.
  const rowKey = (row: ShelfRow) => `${streamKey}:${row.key}`
  const knownRow = (row: ShelfRow) => {
    const kept = memo.shelves.get(rowKey(row))
    return kept && fresh(kept.at) ? kept.items : undefined
  }
  // Rows on their way. One that another row waits for (`not`) is asked for once.
  const coming = useRef(new Map<string, Promise<TmdbResult[]>>())
  function loadRow(row: ShelfRow): Promise<TmdbResult[]> {
    const known = knownRow(row)
    if (known) return Promise.resolve(known)
    const key = rowKey(row)
    const already = coming.current.get(key)
    if (already) return already
    const load = (async () => {
      const [items, not] = await Promise.all([fetchRow(row), row.not ? loadRow(row.not).catch(() => []) : []])
      const elsewhere = new Set(not.map((t) => t.tmdbId))
      const own = items.filter((t) => !elsewhere.has(t.tmdbId))
      memo.shelves.set(key, { at: Date.now(), items: own })
      return own
    })().finally(() => coming.current.delete(key))
    coming.current.set(key, load)
    return load
  }

  // ---- what is on, one chip each ----
  const on: On[] = genreIds.map((id) => ({
    key: `genre:${id}`,
    label: genreWord(genres.find((g) => g.id === id)?.name ?? 'Genre'),
    off: () => toggleGenre(id),
  }))
  if (person) on.push({ key: 'person', label: person.name, off: () => setPerson(null) })
  if (yearNum !== undefined) on.push({ key: 'year', label: year, off: () => setYear('') })
  if (streaming && services === null) {
    on.push({ key: 'services', label: serviceNames(streaming.providerIds, services) })
  } else if (streaming) {
    for (const id of streaming.providerIds) {
      const service = services?.find((s) => s.id === id)
      if (service) on.push({ key: `service:${id}`, label: service.name, service, off: () => dropServices([id]) })
    }
  }

  // A chip is gone once it is pressed, and the focus with it: the one that
  // took its place has it next, or the button that opens them all.
  const onRow = useRef<HTMLDivElement>(null)
  const filtersButton = useRef<HTMLButtonElement>(null)
  const tookOff = useRef<number | null>(null)
  useEffect(() => {
    const at = tookOff.current
    tookOff.current = null
    if (at === null || (document.activeElement && document.activeElement !== document.body)) return
    const left = onRow.current?.querySelectorAll('button') ?? []
    ;(left[Math.min(at, left.length - 1)] ?? filtersButton.current)?.focus({ preventScroll: true })
  }, [on.length])

  /** What is listed answers other words than the ones in the box. */
  const outdated = searching && results.length > 0

  // ---- the shelves ----
  // Films, shows and each set of services keep their own places along a shelf.
  const placeOf = (shelf: string) => `${kind}:${streamKey}:${shelf}`
  const line = lineup(kind, streaming)
  // TMDB's "more like this" takes no streaming filter, so those rows rest
  // while one is on. A row known to be empty is not offered.
  const liked = streaming
    ? []
    : recSeeds
        .filter((s) => kind === 'both' || s.media === kind)
        .map(moreLike)
        .filter((shelf) => knownRow(shelf.rows[0])?.length !== 0)
  // One of them stands open, your latest film before your latest show; any
  // other is the first line under "More to browse".
  const [yours, ...alsoYours] = liked
  const standing: Shelf[] = [...line.trending, ...(yours ? [yours] : []), ...line.now]
  const shelfKey = (shelf: Shelf) => `${shelfAttempt}:${rowKey(shelf.rows[0])}`
  const catalogueDown = downAt !== null && downAt === shelfKey(standing[0])

  return (
    <div className="flex flex-col gap-10">
      <section className="mp-rise">
        <SearchBand value={query} onChange={setQuery} label="Search films and shows" placeholder={`Find a ${WORD[kind]}`} />
        <div className="bleed-x mt-0.5 flex bg-surface">
          <div role="group" aria-label="Films, shows or both" className="flex">
            {KINDS.map(([value, label]) => (
              <Chip key={value} on={kind === value} onClick={() => setKind(value)} className="!min-h-14 !px-5 !text-[18px]">
                {label}
              </Chip>
            ))}
          </div>
          <button
            ref={filtersButton}
            type="button"
            onClick={() => setFiltersOpen(true)}
            aria-haspopup="dialog"
            className="mp-chip ml-auto !min-h-14 !px-5 !text-[18px] !font-bold"
          >
            {on.length > 0 ? `Filters, ${on.length}` : 'Filters'}
          </button>
        </div>

        {on.length > 0 && (
          <div ref={onRow} role="group" aria-label="Filters that are on" className="bleed-x mt-0.5 flex flex-wrap gap-0.5">
            {on.map(({ key, label, service, off }, i) =>
              off ? (
                <Chip
                  key={key}
                  onClick={() => {
                    tookOff.current = i
                    off()
                  }}
                  label={`Take off ${label}`}
                  className="!min-h-12 flex-auto !pl-5"
                >
                  {service && <ProviderLogo provider={service} size={26} />}
                  <span className="min-w-0 flex-1 break-words">{label}</span>
                  <CloseIcon size={14} />
                </Chip>
              ) : (
                <span key={key} className="mp-chip !min-h-12 !pl-5">
                  {label}
                </span>
              ),
            )}
            {/* the rest of the last line, so the words keep to their own size */}
            <span aria-hidden className="flex-[999] bg-surface" />
          </div>
        )}
        {textActive && hasFilters && (
          <p className="t-small mt-3 text-muted">
            A search ignores genre, person and year. Clear it and they count again.
          </p>
        )}
      </section>

      {textActive ? (
        <section aria-label="What the search found" className="relative -mt-5">
          <p role="status" className="sr-only">
            {searching ? 'Looking' : searchSettled ? `${results.length} found` : ''}
          </p>
          {/* The last answer stays up while the next one is on its way. Past the
              first moment it says so, and steps back: these are not for the
              words above. */}
          <p
            aria-hidden
            className="t-small absolute -top-5 left-0 font-semibold transition-opacity duration-200"
            style={{ opacity: outdated ? 1 : 0, transitionDelay: outdated ? '350ms' : '0ms' }}
          >
            Looking…
          </p>
          {results.length > 0 ? (
            <ul
              className="bleed-x flex flex-col gap-0.5 transition-opacity duration-200"
              style={{ opacity: outdated ? 0.4 : 1, transitionDelay: outdated ? '350ms' : '0ms' }}
            >
              {results.map((r) => (
                <li key={`${r.mediaType}:${r.tmdbId}`}>
                  <TitleRow
                    posterPath={r.posterPath}
                    name={r.name}
                    note={[r.year, r.mediaType === 'movie' ? 'film' : 'show'].filter(Boolean).join(', ')}
                    onClick={() => onOpenTitle(r.tmdbId, r.mediaType)}
                  />
                </li>
              ))}
            </ul>
          ) : searchFailed ? (
            <Problem className="bleed-x" onRetry={retrySearch}>
              Search is not responding.
            </Problem>
          ) : searchSettled ? (
            <NothingFound
              title={`No ${WORD[kind]} called “${shortened(query.trim())}”${streaming ? ` to ${streamingPhrase(streaming, services)}` : ''}.`}
            >
              {streaming ? 'Take your services off to look everywhere.' : 'Check the spelling, or try fewer words.'}
            </NothingFound>
          ) : (
            <div aria-hidden className="bleed-x flex flex-col gap-0.5">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="mp-skeleton h-[90px]" />
              ))}
            </div>
          )}
        </section>
      ) : hasFilters ? (
        <section aria-label="What fits" className="-mt-5">
          {peopleOnShows ? (
            <>
              <p className="t-body mb-5">
                People are listed for films only, so there are no shows to find with {person?.name}.
              </p>
              <CtaButton bleed onClick={() => setKind('movie')}>
                Look at films
              </CtaButton>
            </>
          ) : answer === null ? (
            <GridSkeleton />
          ) : answer.results.length > 0 ? (
            <PosterGrid
              items={answer.results.map((r) => ({ ...r, titleId: `${r.mediaType}:${r.tmdbId}` }))}
              onOpenTitle={onOpenTitle}
            />
          ) : answer.missed ? (
            <Problem className="bleed-x" onRetry={retryDiscovery}>
              Could not reach the catalogue.
            </Problem>
          ) : (
            <NothingFound title="Nothing fits all of that.">Take one off and look again.</NothingFound>
          )}
        </section>
      ) : (
        <>
          {/* an open shelf has one row: only the lines below mix films and shows */}
          {standing.map((shelf, i) => {
            const [row] = shelf.rows
            const key = shelfKey(shelf)
            return (
              <LazyShelf
                key={key}
                heading={shelf.name}
                lead={i === 0}
                eager={i < 3}
                known={knownRow(row)}
                load={() => loadRow(row)}
                onLoaded={(items) => items.length === 0 && setDeadEnds((n) => n + 1)}
                onFailed={i === 0 ? () => setDownAt(key) : undefined}
                onRetry={i === 0 ? () => setShelfAttempt((n) => n + 1) : undefined}
                quiet={i > 0 && catalogueDown}
                onPick={(item) => onOpenTitle(item.tmdbId, row.media)}
                startAt={memo.offsets.get(placeOf(shelf.key))}
                onMoved={(left) => memo.offsets.set(placeOf(shelf.key), left)}
              />
            )
          })}
          <BrowseMore
            shelves={[...alsoYours, ...line.more]}
            open={openLine}
            onOpen={setOpenLine}
            all={allLines}
            onAll={() => setAllLines(true)}
            known={knownRow}
            load={loadRow}
            onPick={(item) => onOpenTitle(item.tmdbId, item.mediaType)}
            offsetOf={(key) => memo.offsets.get(placeOf(key)) ?? 0}
            onMoved={(key, left) => memo.offsets.set(placeOf(key), left)}
          />
        </>
      )}

      <footer className="t-small text-muted">
        <p>
          Films and shows from{' '}
          <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer" className="font-bold text-text underline decoration-2 underline-offset-4">
            TMDB
          </a>
          .
        </p>
        {/* The notice TMDB's API terms require "prominently on your application". */}
        <p className="mt-1">This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
        {streaming && <JustWatchCredit className="mt-1" />}
      </footer>

      {filtersOpen && (
        <DiscoverFilters
          kind={kind}
          genres={genres}
          genreIds={genreIds}
          onGenre={toggleGenre}
          person={person}
          onPerson={setPerson}
          year={year}
          onYear={setYear}
          yearUnclear={yearUnclear}
          services={services}
          prefs={streamingPrefs}
          onPrefs={setStreamingPrefs}
          streaming={streaming}
          count={on.length}
          onClear={clearFilters}
          found={hasFilters && !textActive && answer?.whole ? answer.results.length : null}
          onClose={() => setFiltersOpen(false)}
        />
      )}
    </div>
  )
}

/** Where the grid of what fits is about to stand. */
function GridSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Looking for what fits</span>
      <div aria-hidden className="bleed-x grid grid-cols-3 gap-0.5">
        {Array.from({ length: 9 }, (_, i) => (
          <div key={i} className="mp-skeleton aspect-[2/3]" />
        ))}
      </div>
    </div>
  )
}

/** What was typed, quoted back: a sentence of it, up to the last whole word. */
const shortened = (text: string) => (text.length > 40 ? `${text.slice(0, 40).replace(/\s+\S*$/, '')}…` : text)

/** An answer came, and there was nothing in it. */
function NothingFound({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mp-rise">
      <Sticker name="skeptical" className="mb-5 h-36" />
      <h2 className="t-h1 break-words">{title}</h2>
      <p className="t-body mt-2 text-muted">{children}</p>
    </div>
  )
}
