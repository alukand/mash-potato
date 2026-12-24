// TMDB proxy. The TMDB key lives HERE (server-side secret) — never in the
// client binary. Callers must be signed in (verify_jwt is on by default), so
// this is not an open relay.
//
// One function, several ops (routed on `op`, default 'search' for back-compat):
//   { op?: 'search', query, mediaType, streaming? } -> { results: TmdbResult[] }
//   { op: 'detail', tmdbId, mediaType }          -> { detail: TitleDetail | null }
//   { op: 'browse', feed, mediaType }            -> { results: TmdbResult[] }
//   { op: 'genres', mediaType }                  -> { genres: {id,name}[] }
//   { op: 'person', query }                      -> { people: {id,name,profilePath}[] }
//   { op: 'discover', filters, mediaType }       -> { results: TmdbResult[] }
//   { op: 'recommendations', tmdbId, mediaType } -> { results: TmdbResult[] }
//   { op: 'providers', tmdbId, mediaType, region? } -> { providers: WatchProviders | null }
//   { op: 'season', tmdbId, season }             -> { season: SeasonDetail | null }
//   { op: 'services', region? }                  -> { services: {id,name,logoPath}[] }
// A TV detail also carries `seasonList` (every season, specials last), and
// 'season' returns one season with its episodes, so seasons and episodes can
// be rated as titles of their own.
// where mediaType is 'movie' | 'tv', feed is 'trending' | 'popular' |
// 'top_rated' | 'now_playing' | 'upcoming' (the last two map to TMDB's
// on-the-air / airing-today lists on the TV side), and filters is
// { genreIds?: number[]; personId?: number; year?: number;
//   yearFrom?: number; yearTo?: number; sortBy?: 'rating' | 'newest';
//   minVotes?: number; maxVotes?: number; minRating?: number;
//   language?: string (ISO 639-1 original language — 'ja' + genre 16 = anime);
//   streaming?: StreamingFilter; onTheAir?: boolean (TV) }.
// streaming is { providerIds: number[]; monetization: 'stream' | 'rent_buy';
//   region } (the viewer's services; see "the streaming filter" below).

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

const TMDB = 'https://api.themoviedb.org/3'

interface TmdbListItem {
  id: number
  title?: string
  name?: string
  release_date?: string
  first_air_date?: string
  poster_path?: string | null
}

// A search/browse row — the compact shape the client's TmdbResult expects.
function mapListItem(r: TmdbListItem) {
  const date = r.release_date ?? r.first_air_date ?? ''
  const year = /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null
  return {
    tmdbId: r.id,
    name: r.title ?? r.name ?? 'Untitled',
    year,
    posterPath: r.poster_path ?? null,
  }
}

/** "2025-03-14" -> 2025; anything else -> null. */
function yearOf(date: string | null | undefined): number | null {
  return date && /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null
}

type MediaType = 'movie' | 'tv'

function normalizeMediaType(value: unknown): MediaType {
  return value === 'tv' ? 'tv' : 'movie'
}

async function tmdbFetch(path: string, apiKey: string, params: Record<string, string> = {}) {
  const search = new URLSearchParams({ api_key: apiKey, language: 'en-US', ...params })
  const res = await fetch(`${TMDB}${path}?${search.toString()}`)
  return res
}

// ---- the streaming filter (JustWatch data via TMDB) ----------------------
// Discover can narrow anything to the viewer's services: titles on ANY of
// these providers in their region, to stream (a subscription, or free) or to
// rent or buy. TMDB's discover takes that as query params. Its search has no
// such filter, so a filtered search checks each hit's providers itself.
type Monetization = 'stream' | 'rent_buy'

interface StreamingFilter {
  providerIds: number[]
  monetization: Monetization
  region: string
}

const MONETIZATION_TYPES: Record<Monetization, string[]> = {
  stream: ['flatrate', 'free', 'ads'],
  rent_buy: ['rent', 'buy'],
}

/** A storefront region ('US'); anything malformed is the US. */
function regionOf(value: unknown): string {
  return typeof value === 'string' && /^[A-Z]{2}$/.test(value) ? value : 'US'
}

/** The request's streaming filter, or null when it names no service. */
function streamingOf(value: unknown): StreamingFilter | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const ids = Array.isArray(v.providerIds)
    ? v.providerIds.filter((id): id is number => Number.isInteger(id) && (id as number) > 0)
    : []
  const providerIds = [...new Set(ids)].slice(0, 30)
  if (providerIds.length === 0) return null
  return {
    providerIds,
    monetization: v.monetization === 'rent_buy' ? 'rent_buy' : 'stream',
    region: regionOf(v.region),
  }
}

/** Does this title stream (or rent, or sell) on one of the filter's services? */
async function onServices(
  mediaType: MediaType,
  tmdbId: number,
  filter: StreamingFilter,
  apiKey: string,
): Promise<boolean> {
  const res = await tmdbFetch(`/${mediaType}/${tmdbId}/watch/providers`, apiKey)
  if (!res.ok) return false
  const data = (await res.json()) as { results?: Record<string, Record<string, unknown>> }
  const forRegion = data.results?.[filter.region]
  if (!forRegion) return false
  const wanted = new Set(filter.providerIds)
  return MONETIZATION_TYPES[filter.monetization].some((type) => {
    const list = forRegion[type]
    return Array.isArray(list) && (list as TmdbProvider[]).some((p) => wanted.has(p.provider_id ?? -1))
  })
}

// A filtered search checks this many hits per side: one TMDB call each, all
// inside this one edge call (so the caller's rate limit counts it once).
const STREAMING_SEARCH_CHECKS = 10

// ---- op: search ----------------------------------------------------------
async function handleSearch(body: Record<string, unknown>, apiKey: string): Promise<Response> {
  const query = String(body.query ?? '').trim()
  const mediaType = normalizeMediaType(body.mediaType)
  if (query.length < 2 || query.length > 200) return json({ results: [] })

  const res = await tmdbFetch(`/search/${mediaType}`, apiKey, {
    query,
    include_adult: 'false',
    page: '1',
  })
  if (!res.ok) return json({ error: `TMDB responded ${res.status}` }, 502)
  const data = (await res.json()) as { results?: TmdbListItem[] }
  const results = data.results ?? []
  const streaming = streamingOf(body.streaming)
  // How many to hand back: up to a full TMDB page when the caller asks
  // (Discover's grid shows them all). An app version that sends no limit
  // gets the short list its dropdowns were built for.
  const limit =
    typeof body.limit === 'number' && Number.isFinite(body.limit)
      ? Math.min(20, Math.max(1, Math.floor(body.limit)))
      : 8
  if (!streaming) return json({ results: results.slice(0, limit).map(mapListItem) })

  const candidates = results.slice(0, STREAMING_SEARCH_CHECKS)
  const keep = await Promise.all(
    candidates.map((r) => onServices(mediaType, r.id, streaming, apiKey).catch(() => false)),
  )
  return json({ results: candidates.filter((_, i) => keep[i]).slice(0, limit).map(mapListItem) })
}

// ---- op: browse (list shelves: trending / popular / top rated / new) ------
// Feed names stay media-neutral; the TV side maps the theater-flavored ones
// to TMDB's closest list (on the air / airing today).
const BROWSE_FEEDS: Record<string, { movie: string; tv: string }> = {
  trending: { movie: '/trending/movie/week', tv: '/trending/tv/week' },
  popular: { movie: '/movie/popular', tv: '/tv/popular' },
  top_rated: { movie: '/movie/top_rated', tv: '/tv/top_rated' },
  now_playing: { movie: '/movie/now_playing', tv: '/tv/on_the_air' },
  upcoming: { movie: '/movie/upcoming', tv: '/tv/airing_today' },
}

async function handleBrowse(body: Record<string, unknown>, apiKey: string): Promise<Response> {
  const mediaType = normalizeMediaType(body.mediaType)
  const feed =
    typeof body.feed === 'string' && body.feed in BROWSE_FEEDS ? body.feed : 'trending'
  const path = BROWSE_FEEDS[feed][mediaType]

  const res = await tmdbFetch(path, apiKey, { page: '1' })
  if (!res.ok) return json({ error: `TMDB responded ${res.status}` }, 502)
  const data = (await res.json()) as { results?: TmdbListItem[] }
  return json({ results: (data.results ?? []).slice(0, 14).map(mapListItem) })
}

// ---- op: detail (full page for one title) --------------------------------
interface TmdbDetail {
  id: number
  adult?: boolean
  title?: string
  name?: string
  overview?: string
  release_date?: string
  first_air_date?: string
  poster_path?: string | null
  backdrop_path?: string | null
  vote_average?: number
  vote_count?: number
  runtime?: number | null
  episode_run_time?: number[]
  number_of_seasons?: number | null
  seasons?: {
    season_number?: number
    name?: string
    poster_path?: string | null
    episode_count?: number
    air_date?: string | null
  }[]
  genres?: { id: number; name: string }[]
  credits?: {
    cast?: { name?: string; character?: string; profile_path?: string | null }[]
  }
}

async function handleDetail(body: Record<string, unknown>, apiKey: string): Promise<Response> {
  const tmdbId = Number(body.tmdbId)
  const mediaType = normalizeMediaType(body.mediaType)
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return json({ error: 'invalid tmdbId' }, 400)

  const res = await tmdbFetch(`/${mediaType}/${tmdbId}`, apiKey, {
    append_to_response: 'credits',
  })
  if (res.status === 404) return json({ detail: null })
  if (!res.ok) return json({ error: `TMDB responded ${res.status}` }, 502)
  const d = (await res.json()) as TmdbDetail
  // Search and Discover never list these (include_adult), so a page opened by
  // its number does not show one either.
  if (d.adult === true) return json({ detail: null })

  const date = d.release_date ?? d.first_air_date ?? ''
  const year = /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null
  const runtimeMinutes =
    mediaType === 'movie'
      ? (d.runtime ?? null)
      : (d.episode_run_time && d.episode_run_time.length > 0 ? d.episode_run_time[0] : null)

  const detail = {
    tmdbId: d.id,
    mediaType,
    name: d.title ?? d.name ?? 'Untitled',
    year,
    overview: d.overview ?? '',
    genres: (d.genres ?? []).map((g) => g.name),
    genreIds: (d.genres ?? []).map((g) => g.id),
    runtimeMinutes,
    seasons: mediaType === 'tv' ? (d.number_of_seasons ?? null) : null,
    // Specials (season 0) go last: people look for Season 1 first.
    seasonList:
      mediaType === 'tv'
        ? (d.seasons ?? [])
            .filter((s) => Number.isInteger(s.season_number) && (s.season_number as number) >= 0)
            .map((s) => ({
              seasonNumber: s.season_number as number,
              name: s.name ?? `Season ${s.season_number}`,
              posterPath: s.poster_path ?? null,
              episodeCount: s.episode_count ?? 0,
              year: yearOf(s.air_date),
            }))
            .sort((a, b) => (a.seasonNumber === 0 ? 1 : b.seasonNumber === 0 ? -1 : a.seasonNumber - b.seasonNumber))
        : [],
    tmdbRating: typeof d.vote_average === 'number' ? Math.round(d.vote_average * 10) / 10 : null,
    voteCount: d.vote_count ?? 0,
    posterPath: d.poster_path ?? null,
    backdropPath: d.backdrop_path ?? null,
    cast: (d.credits?.cast ?? []).slice(0, 8).map((c) => ({
      name: c.name ?? '',
      character: c.character ?? '',
      profilePath: c.profile_path ?? null,
    })),
  }
  return json({ detail })
}

// ---- op: season (one season of a show, with its episodes) ---------------
interface TmdbSeason {
  season_number?: number
  name?: string
  overview?: string
  poster_path?: string | null
  air_date?: string | null
  episodes?: {
    episode_number?: number
    name?: string
    overview?: string
    air_date?: string | null
    runtime?: number | null
    still_path?: string | null
    vote_average?: number
  }[]
}

async function handleSeason(body: Record<string, unknown>, apiKey: string): Promise<Response> {
  const tmdbId = Number(body.tmdbId)
  const season = Number(body.season)
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return json({ error: 'invalid tmdbId' }, 400)
  if (!Number.isInteger(season) || season < 0 || season > 999) {
    return json({ error: 'invalid season' }, 400)
  }

  const res = await tmdbFetch(`/tv/${tmdbId}/season/${season}`, apiKey)
  if (res.status === 404) return json({ season: null })
  if (!res.ok) return json({ error: `TMDB responded ${res.status}` }, 502)
  const s = (await res.json()) as TmdbSeason

  return json({
    season: {
      tmdbId,
      seasonNumber: season,
      name: s.name ?? (season === 0 ? 'Specials' : `Season ${season}`),
      overview: s.overview ?? '',
      posterPath: s.poster_path ?? null,
      year: yearOf(s.air_date),
      // A daily show can run to hundreds; nobody scrolls past this many.
      episodes: (s.episodes ?? [])
        .filter((e) => Number.isInteger(e.episode_number) && (e.episode_number as number) >= 0)
        .slice(0, 500)
        .map((e) => ({
          episodeNumber: e.episode_number as number,
          name: e.name ?? `Episode ${e.episode_number}`,
          overview: e.overview ?? '',
          airDate: e.air_date ?? null,
          year: yearOf(e.air_date),
          runtimeMinutes: e.runtime ?? null,
          stillPath: e.still_path ?? null,
          tmdbRating:
            typeof e.vote_average === 'number' ? Math.round(e.vote_average * 10) / 10 : null,
        })),
    },
  })
}

// ---- op: genres (the genre catalog for the filter chips) -----------------
async function handleGenres(body: Record<string, unknown>, apiKey: string): Promise<Response> {
  const mediaType = normalizeMediaType(body.mediaType)
  const res = await tmdbFetch(`/genre/${mediaType}/list`, apiKey)
  if (!res.ok) return json({ error: `TMDB responded ${res.status}` }, 502)
  const data = (await res.json()) as { genres?: { id: number; name: string }[] }
  return json({ genres: data.genres ?? [] })
}

// ---- op: person (actor / director lookup for the people filter) ----------
interface TmdbPerson {
  id: number
  name?: string
  profile_path?: string | null
  known_for_department?: string
}

async function handlePerson(body: Record<string, unknown>, apiKey: string): Promise<Response> {
  const query = String(body.query ?? '').trim()
  if (query.length < 2 || query.length > 100) return json({ people: [] })

  const res = await tmdbFetch('/search/person', apiKey, {
    query,
    include_adult: 'false',
    page: '1',
  })
  if (!res.ok) return json({ error: `TMDB responded ${res.status}` }, 502)
  const data = (await res.json()) as { results?: TmdbPerson[] }
  return json({
    people: (data.results ?? []).slice(0, 8).map((p) => ({
      id: p.id,
      name: p.name ?? '',
      profilePath: p.profile_path ?? null,
      department: p.known_for_department ?? null,
    })),
  })
}

// ---- op: discover (filter by genre / person / year / era / acclaim) -------
interface DiscoverFilters {
  genreIds?: number[]
  personId?: number
  year?: number
  /** Inclusive release-year range (decade shelves and the like). */
  yearFrom?: number
  yearTo?: number
  /** Default is popularity; 'rating' needs minVotes to mean anything. */
  sortBy?: 'rating' | 'newest'
  minVotes?: number
  maxVotes?: number
  minRating?: number
  /** ISO 639-1 original language ('ja' + genre 16 is the anime recipe). */
  language?: string
  /** Only titles on the viewer's services (see the streaming filter). */
  streaming?: unknown
  /** TV only: an episode airs in the coming week (TMDB's "on the air"). */
  onTheAir?: boolean
}

const intOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : null

async function handleDiscover(body: Record<string, unknown>, apiKey: string): Promise<Response> {
  const mediaType = normalizeMediaType(body.mediaType)
  const filters = (body.filters ?? {}) as DiscoverFilters
  const dateKey = mediaType === 'movie' ? 'primary_release_date' : 'first_air_date'

  const params: Record<string, string> = {
    sort_by:
      filters.sortBy === 'rating'
        ? 'vote_average.desc'
        : filters.sortBy === 'newest'
          ? `${dateKey}.desc`
          : 'popularity.desc',
    include_adult: 'false',
    page: '1',
  }
  if (Array.isArray(filters.genreIds) && filters.genreIds.length > 0) {
    params.with_genres = filters.genreIds.join(',')
  }
  // with_people matches cast OR crew, so one control covers actors + directors.
  // Films only: TMDB's TV discover has no people filter and ignores it.
  if (typeof filters.personId === 'number' && mediaType === 'movie') {
    params.with_people = String(filters.personId)
  }
  if (typeof filters.year === 'number') {
    params[mediaType === 'movie' ? 'primary_release_year' : 'first_air_date_year'] = String(
      filters.year,
    )
  }
  const yearFrom = intOrNull(filters.yearFrom)
  const yearTo = intOrNull(filters.yearTo)
  if (yearFrom !== null) params[`${dateKey}.gte`] = `${yearFrom}-01-01`
  if (yearTo !== null) params[`${dateKey}.lte`] = `${yearTo}-12-31`
  const minVotes = intOrNull(filters.minVotes)
  const maxVotes = intOrNull(filters.maxVotes)
  if (minVotes !== null) params['vote_count.gte'] = String(minVotes)
  if (maxVotes !== null) params['vote_count.lte'] = String(maxVotes)
  if (typeof filters.minRating === 'number' && Number.isFinite(filters.minRating)) {
    params['vote_average.gte'] = String(filters.minRating)
  }
  if (typeof filters.language === 'string' && /^[a-z]{2}$/.test(filters.language)) {
    params.with_original_language = filters.language
  }
  const streaming = streamingOf(filters.streaming)
  if (streaming) {
    params.watch_region = streaming.region
    params.with_watch_providers = streaming.providerIds.join('|')
    params.with_watch_monetization_types = MONETIZATION_TYPES[streaming.monetization].join('|')
  }
  if (filters.onTheAir === true && mediaType === 'tv') {
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
    params['air_date.gte'] = day(0)
    params['air_date.lte'] = day(7)
  }

  const res = await tmdbFetch(`/discover/${mediaType}`, apiKey, params)
  if (!res.ok) return json({ error: `TMDB responded ${res.status}` }, 502)
  const data = (await res.json()) as { results?: TmdbListItem[] }
  return json({ results: (data.results ?? []).slice(0, 20).map(mapListItem) })
}

// ---- op: recommendations (TMDB's "more like this" for one title) ----------
async function handleRecommendations(
  body: Record<string, unknown>,
  apiKey: string,
): Promise<Response> {
  const tmdbId = Number(body.tmdbId)
  const mediaType = normalizeMediaType(body.mediaType)
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return json({ error: 'invalid tmdbId' }, 400)

  const res = await tmdbFetch(`/${mediaType}/${tmdbId}/recommendations`, apiKey, { page: '1' })
  if (res.status === 404) return json({ results: [] })
  if (!res.ok) return json({ error: `TMDB responded ${res.status}` }, 502)
  const data = (await res.json()) as { results?: TmdbListItem[] }
  return json({ results: (data.results ?? []).slice(0, 16).map(mapListItem) })
}

// ---- op: providers (where to stream / rent / buy; JustWatch data) ---------
interface TmdbProvider {
  provider_id?: number
  provider_name?: string
  logo_path?: string | null
  display_priority?: number
}

const byPriority = (a: TmdbProvider, b: TmdbProvider) =>
  (a.display_priority ?? 99) - (b.display_priority ?? 99)

// `after` is listed behind `list`, each in TMDB's own order, and a service
// shows once: TMDB files some under two kinds at the same time (free AND with
// ads), and the app keys its logos by name.
function mapProviders(list: TmdbProvider[] | undefined, after: TmdbProvider[] = []) {
  const seen = new Set<string>()
  return [...(list ?? [])]
    .sort(byPriority)
    .concat([...after].sort(byPriority))
    .map((p) => ({ name: p.provider_name ?? 'Unknown', logoPath: p.logo_path ?? null }))
    .filter((p) => {
      const key = p.name.trim().toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, 8)
}

async function handleProviders(body: Record<string, unknown>, apiKey: string): Promise<Response> {
  const mediaType = normalizeMediaType(body.mediaType)
  const tmdbId = Number(body.tmdbId)
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return json({ providers: null })
  const region = /^[A-Z]{2}$/.test(String(body.region ?? '')) ? String(body.region) : 'US'

  const res = await tmdbFetch(`/${mediaType}/${tmdbId}/watch/providers`, apiKey)
  if (!res.ok) return json({ error: `TMDB responded ${res.status}` }, 502)
  const data = (await res.json()) as {
    results?: Record<
      string,
      {
        link?: string
        flatrate?: TmdbProvider[]
        rent?: TmdbProvider[]
        buy?: TmdbProvider[]
        free?: TmdbProvider[]
        ads?: TmdbProvider[]
      }
    >
  }
  const forRegion = data.results?.[region] ?? (region !== 'US' ? data.results?.US : undefined)
  if (!forRegion) return json({ providers: null })
  return json({
    providers: {
      link: forRegion.link ?? null,
      // The same three kinds Discover's Stream filter matches
      // (MONETIZATION_TYPES), so a title found there lists that service here.
      // Ad-supported services come after the rest, so the list an older app
      // version showed keeps its order and only gains entries at the end.
      stream: mapProviders(
        [...(forRegion.flatrate ?? []), ...(forRegion.free ?? [])],
        forRegion.ads ?? [],
      ),
      rent: mapProviders(forRegion.rent),
      buy: mapProviders(forRegion.buy),
    },
  })
}

// ---- op: services (a region's streaming services, for the filter) --------
interface TmdbService {
  provider_id?: number
  provider_name?: string
  logo_path?: string | null
  display_priority?: number
  display_priorities?: Record<string, number>
}

// Ad tiers and resold channels repeat a service the list already has
// ("Netflix Standard with Ads", "Max Amazon Channel"), and filtering on the
// service itself already finds their titles.
const REPEAT_SERVICE = /with ads|amazon channel|apple tv channel|roku premium channel/i

// The whole region, best ranked first: the app picks which to lead with
// (lib/streaming.ts), since TMDB's ranking buries some big services.
const SERVICES_LISTED = 300

async function handleServices(body: Record<string, unknown>, apiKey: string): Promise<Response> {
  const region = regionOf(body.region)
  const lists = await Promise.all(
    (['movie', 'tv'] as const).map(async (m) => {
      const res = await tmdbFetch(`/watch/providers/${m}`, apiKey, { watch_region: region })
      if (!res.ok) return null
      const data = (await res.json()) as { results?: TmdbService[] }
      return data.results ?? []
    }),
  )
  if (lists.every((l) => l === null)) return json({ error: 'TMDB did not answer' }, 502)

  // One list across films and shows, in TMDB's order for this region.
  const byId = new Map<number, { id: number; name: string; logoPath: string | null; rank: number }>()
  for (const list of lists) {
    for (const p of list ?? []) {
      const id = p.provider_id
      if (!Number.isInteger(id) || !p.provider_name || REPEAT_SERVICE.test(p.provider_name)) continue
      const rank = p.display_priorities?.[region] ?? p.display_priority ?? 999
      const seen = byId.get(id as number)
      if (!seen || rank < seen.rank) {
        byId.set(id as number, { id: id as number, name: p.provider_name, logoPath: p.logo_path ?? null, rank })
      }
    }
  }
  const services = [...byId.values()]
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
    .slice(0, SERVICES_LISTED)
    .map(({ id, name, logoPath }) => ({ id, name, logoPath }))
  return json({ services })
}

/** Requests one caller may make in a minute. Well above real browsing. */
const RATE_LIMIT = 120
const RATE_WINDOW_SECONDS = 60

/**
 * Charge this request against the caller's bucket.
 *
 * Runs as the CALLER (their Authorization header is forwarded verbatim), so
 * consume_rate_limit sees their auth.uid() and cannot be aimed at anyone else.
 * Returns a 429 Response when the bucket is full, otherwise null.
 *
 * Fails OPEN: if the limiter itself is unreachable, browsing should still work.
 * A rate limiter that takes the app down when it breaks is worse than the
 * abuse it prevents.
 */
async function rateLimit(req: Request): Promise<Response | null> {
  const authorization = req.headers.get('Authorization')
  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  if (!authorization || !url || !anonKey) return null

  try {
    const res = await fetch(`${url}/rest/v1/rpc/consume_rate_limit`, {
      method: 'POST',
      headers: { Authorization: authorization, apikey: anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_bucket: 'tmdb_proxy',
        p_limit: RATE_LIMIT,
        p_window_seconds: RATE_WINDOW_SECONDS,
      }),
    })
    if (res.ok) return null
    const detail = (await res.json().catch(() => ({}))) as { message?: string }
    // Only a tripped limit should block; anything else (a 401 from an expired
    // token, a 500) is the limiter's problem, not the caller's.
    if (/too fast/i.test(detail.message ?? '')) {
      return json({ error: 'you are searching too fast, give it a moment' }, 429)
    }
    return null
  } catch {
    return null
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }
  if (req.method !== 'POST') {
    return json({ error: 'method not allowed' }, 405)
  }

  const apiKey = Deno.env.get('TMDB_API_KEY')
  if (!apiKey) {
    return json({ error: 'TMDB_API_KEY is not configured' }, 500)
  }

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return json({ error: 'invalid JSON body' }, 400)
  }

  // Signed-in is not the same as entitled to unlimited quota: this proxy
  // spends OUR TMDB key, so one account must not be able to drain it. Counted
  // in Postgres (consume_rate_limit) rather than in memory, because edge
  // instances are ephemeral and a per-instance counter limits nothing.
  const limited = await rateLimit(req)
  if (limited) return limited

  const op = body.op ?? 'search'
  switch (op) {
    case 'search':
      return handleSearch(body, apiKey)
    case 'browse':
      return handleBrowse(body, apiKey)
    case 'detail':
      return handleDetail(body, apiKey)
    case 'genres':
      return handleGenres(body, apiKey)
    case 'person':
      return handlePerson(body, apiKey)
    case 'discover':
      return handleDiscover(body, apiKey)
    case 'recommendations':
      return handleRecommendations(body, apiKey)
    case 'providers':
      return handleProviders(body, apiKey)
    case 'season':
      return handleSeason(body, apiKey)
    case 'services':
      return handleServices(body, apiKey)
    default:
      return json({ error: `unknown op: ${String(op)}` }, 400)
  }
})
