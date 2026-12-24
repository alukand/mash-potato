import type { BrowseFeed, DiscoverFilters } from './api'
import type { StreamingFilter } from './streaming'

// What stands on Discover's shelves. Pure: the screen does the asking.
//
// A shelf is an IDEA ("Comedy nights") with one or two rows behind it, a film
// recipe and a show recipe. With All chosen the two are mixed, so an idea is
// listed once; with Films or Shows only that side of it is asked for.

export type Side = 'movie' | 'tv'
/** The choice under the search field: both sides of TMDB, or one of them. */
export type Kind = 'both' | Side

/** How a row is fetched: a TMDB list, a discover query, or "more like this one". */
export type Recipe =
  | { kind: 'browse'; feed: BrowseFeed }
  | { kind: 'discover'; filters: DiscoverFilters }
  | { kind: 'like'; tmdbId: number }

export interface ShelfRow {
  /** Unique and stable: what Discover remembers is filed under it. */
  key: string
  media: Side
  recipe: Recipe
  /** Anything in this row does not belong in this one. */
  not?: ShelfRow
}

export interface Shelf {
  key: string
  name: string
  /** One row, or a film row and a show row to be mixed. */
  rows: ShelfRow[]
}

interface Idea {
  key: string
  name: string
  /** What to call it where only shows are on the page, if that takes other words. */
  showName?: string
  movie?: Recipe
  tv?: Recipe
  /** Keep out whatever this other idea already has. */
  not?: Idea
}

const browse = (feed: BrowseFeed): Recipe => ({ kind: 'browse', feed })
const discover = (filters: DiscoverFilters): Recipe => ({ kind: 'discover', filters })
const genre = (id: number): Recipe => discover({ genreIds: [id] })

const THIS_YEAR = new Date().getFullYear()
// A gem needs time to become hidden: stop two years back, so brand-new titles
// with a handful of inflated early votes don't crowd it.
const GEMS_MAX_YEAR = THIS_YEAR - 2
// Anime is not a TMDB genre; the standard recipe is Animation + Japanese.
const ANIME = discover({ genreIds: [16], language: 'ja' })

const IN_THEATERS: Idea = { key: 'theaters', name: 'In theaters now', movie: browse('now_playing') }
const ON_THE_AIR: Idea = { key: 'onair', name: 'On the air now', tv: browse('now_playing') }
// TMDB calls a film upcoming until the last country has it, so half of that
// list is already playing. One film cannot be on both shelves.
const COMING_SOON: Idea = { key: 'soon', name: 'Coming soon', movie: browse('upcoming'), not: IN_THEATERS }

/** Everything else, in the order people ask for it. */
const IDEAS: Idea[] = [
  { key: 'popular', name: 'Popular right now', movie: browse('popular'), tv: browse('popular') },
  { key: 'top', name: 'All-time greats', movie: browse('top_rated'), tv: browse('top_rated') },
  {
    key: 'gems',
    name: 'Hidden gems',
    movie: discover({ sortBy: 'rating', minRating: 7.4, minVotes: 200, maxVotes: 2500, yearTo: GEMS_MAX_YEAR }),
    tv: discover({ sortBy: 'rating', minRating: 7.6, minVotes: 100, maxVotes: 1500, yearTo: GEMS_MAX_YEAR }),
  },
  { key: 'comedy', name: 'Comedy nights', showName: 'Comedies', movie: genre(35), tv: genre(35) },
  { key: 'horror', name: 'Horror nights', movie: genre(27) },
  {
    key: 'thrillers',
    name: 'Great thrillers',
    movie: discover({ genreIds: [53], sortBy: 'rating', minVotes: 800 }),
  },
  // TMDB has one genre for both on TV
  { key: 'scifi', name: 'Sci-fi', showName: 'Sci-fi and fantasy', movie: genre(878), tv: genre(10765) },
  { key: 'action', name: 'Action', showName: 'Action and adventure', movie: genre(28), tv: genre(10759) },
  { key: 'crime', name: 'Crime', movie: genre(80), tv: genre(80) },
  { key: 'anime', name: 'Anime', movie: ANIME, tv: ANIME },
  { key: 'romance', name: 'Love stories', movie: genre(10749) },
  {
    key: 'nineties',
    name: 'The 90s',
    movie: discover({ yearFrom: 1990, yearTo: 1999, minVotes: 300 }),
    tv: discover({ yearFrom: 1990, yearTo: 1999, minVotes: 200 }),
  },
  { key: 'eighties', name: 'The 80s', movie: discover({ yearFrom: 1980, yearTo: 1989, minVotes: 300 }) },
  { key: 'family', name: 'Family night', showName: 'For the kids', movie: genre(10751), tv: genre(10762) },
  { key: 'drama', name: 'Drama series', showName: 'Drama', tv: genre(18) },
  { key: 'mystery', name: 'Mysteries', movie: genre(9648), tv: genre(9648) },
  { key: 'fantasy', name: 'Fantasy', movie: genre(14) },
  { key: 'animated', name: 'Animated', movie: genre(16), tv: genre(16) },
  { key: 'docs', name: 'Documentaries', showName: 'Documentary series', movie: genre(99), tv: genre(99) },
  { key: 'music', name: 'Music and musicals', movie: genre(10402) },
  { key: 'war', name: 'War stories', movie: genre(10752) },
  { key: 'western', name: 'Westerns', movie: genre(37) },
  { key: 'history', name: 'History', movie: genre(36) },
  { key: 'reality', name: 'Reality TV', tv: genre(10764) },
]

// With "Where to watch" on, every row becomes a discover query on those
// services. TMDB's list feeds take no such filter, so each maps to its nearest
// recipe: trending becomes new and popular, and the theater rows drop out
// (nothing in theaters streams yet).
function onServices(recipe: Recipe, media: Side, streaming: StreamingFilter): Recipe | null {
  const on = (filters: DiscoverFilters) => discover({ ...filters, streaming })
  if (recipe.kind === 'like') return null
  if (recipe.kind === 'discover') return on(recipe.filters)
  switch (recipe.feed) {
    case 'trending':
      return on({ yearFrom: THIS_YEAR - 1 })
    case 'popular':
      return on({})
    case 'top_rated':
      return on({ sortBy: 'rating', minVotes: media === 'movie' ? 1000 : 300 })
    case 'now_playing':
      return media === 'tv' ? on({ onTheAir: true }) : null
    case 'upcoming':
      return null
  }
}

function shelfOf(idea: Idea, kind: Kind, streaming: StreamingFilter | null): Shelf | null {
  const rows = (['movie', 'tv'] as const).flatMap((media): ShelfRow[] => {
    const own = kind === 'both' || kind === media ? idea[media] : undefined
    const recipe = own && streaming ? onServices(own, media, streaming) : own
    if (!recipe) return []
    const not = idea.not && shelfOf(idea.not, media, streaming)?.rows[0]
    return [{ key: `${media}:${idea.key}`, media, recipe, ...(not && { not }) }]
  })
  if (rows.length === 0) return null
  return { key: idea.key, name: (kind === 'tv' && idea.showName) || idea.name, rows }
}

export interface Lineup {
  /** Open, at the top of the page. */
  trending: Shelf[]
  /** Open, after the one row picked from your own ratings. */
  now: Shelf[]
  /** A line each, under "More to browse". */
  more: Shelf[]
}

/** What stands where for a choice of kind and services. At most four shelves are open. */
export function lineup(kind: Kind, streaming: StreamingFilter | null): Lineup {
  const build = (ideas: Idea[]) => ideas.flatMap((idea) => shelfOf(idea, kind, streaming) ?? [])
  const word = streaming ? 'New and popular' : 'Trending'
  // One "now" is open: theaters, or what is on the air where theaters are out.
  const [first, ...rest] = build([IN_THEATERS, ON_THE_AIR])
  return {
    trending: build([
      { key: 'trending-films', name: `${word} films`, movie: browse('trending') },
      { key: 'trending-shows', name: `${word} shows`, tv: browse('trending') },
    ]),
    now: [...(first ? [first] : []), ...build([COMING_SOON])],
    more: [...rest, ...build(IDEAS)],
  }
}

/** "Because you rated Perfect Days": more like one film or show of yours. */
export function moreLike(seed: { media: Side; tmdbId: number; name: string }): Shelf {
  const key = `like:${seed.media}:${seed.tmdbId}`
  return {
    key,
    name: `Because you rated ${seed.name}`,
    rows: [{ key, media: seed.media, recipe: { kind: 'like', tmdbId: seed.tmdbId } }],
  }
}

/** Films and shows in turn, so neither side buries the other. */
export function mix<T>(lists: T[][]): T[] {
  const [a = [], b = []] = lists
  return Array.from({ length: Math.max(a.length, b.length) }).flatMap((_, i) => [...a.slice(i, i + 1), ...b.slice(i, i + 1)])
}

/** A genre as the app writes it: TMDB says "Science Fiction" and "Sci-Fi & Fantasy". */
export function genreWord(name: string): string {
  const plain = name.replace(/ & /g, ' and ')
  // a word in capitals ("TV") is a name of its own and stays as it is
  return plain.charAt(0) + plain.slice(1).replace(/\b[A-Z][a-z]+/g, (word) => word.toLowerCase())
}
