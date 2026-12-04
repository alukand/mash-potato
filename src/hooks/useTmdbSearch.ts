import { useCallback, useEffect, useState } from 'react'
import { searchTitles } from '../lib/api'
import type { TmdbResult } from '../lib/api'
import { streamingKey } from '../lib/streaming'
import type { StreamingFilter } from '../lib/streaming'

/** A search hit that knows which side of TMDB it came from. */
export interface TaggedResult extends TmdbResult {
  mediaType: 'movie' | 'tv'
}

/** Films and shows interleaved (film first), up to `cap` of them. */
function interleave(movies: TaggedResult[], shows: TaggedResult[], cap: number): TaggedResult[] {
  const out: TaggedResult[] = []
  const n = Math.max(movies.length, shows.length)
  for (let i = 0; i < n && out.length < cap; i++) {
    if (movies[i]) out.push(movies[i])
    if (shows[i] && out.length < cap) out.push(shows[i])
  }
  return out
}

/**
 * Debounced TMDB search (through the Edge Function) as the user types.
 * `media: 'both'` searches films AND shows together and interleaves the
 * results; every hit is tagged with its mediaType either way. Results are
 * empty until the query is >= 2 chars; `enabled` lets a caller pause
 * searching (e.g. once a result has been picked). `streaming` keeps only
 * hits on those services (Discover's "Where to watch"). `cap` is the most
 * results to hand back: 10 keeps a dropdown tidy, Discover's grid asks for
 * more. `seed` is the caller's own copy of the results for exactly these
 * inputs (Discover remounting after a title page): they show at once and
 * nothing is fetched.
 *
 * `failed` says the search got no answer at all (offline, a 502), which is
 * not the same as no matches, and `retry` runs it again. `settled` is true
 * while `results` are the whole answer to the inputs as they stand.
 */
export function useTmdbSearch(
  query: string,
  media: 'movie' | 'tv' | 'both',
  enabled = true,
  streaming: StreamingFilter | null = null,
  cap = 10,
  seed: TaggedResult[] | null = null,
) {
  // The filter by value, so a new object with the same picks doesn't refetch.
  const filterKey = streamingKey(streaming)
  // Everything a search depends on, as one value. What `results` answer is
  // kept beside them, so leftovers from the last query never pass for it.
  const inputs = [query.trim(), media, filterKey, cap].join('\n')
  const [results, setResults] = useState<TaggedResult[]>(() => seed ?? [])
  const [answered, setAnswered] = useState<string | null>(() => (seed ? inputs : null))
  const [searching, setSearching] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const q = query.trim()
    if (!enabled || q.length < 2) {
      setResults([])
      setAnswered(null)
      setSearching(false)
      setFailed(false)
      return
    }
    // Already answered (a seed, or the same search typed again): keep it.
    if (answered === inputs) {
      setSearching(false)
      return
    }
    setSearching(true)
    setFailed(false)
    let stale = false
    const timer = setTimeout(() => {
      // A side that never replies counts as missed, not as empty.
      let missed = false
      const side = (t: 'movie' | 'tv'): Promise<TaggedResult[]> =>
        searchTitles(q, t, streaming)
          .then((rs: TmdbResult[]) => rs.map((r) => ({ ...r, mediaType: t })))
          .catch(() => {
            missed = true
            return []
          })
      const run =
        media === 'both'
          ? Promise.all([side('movie'), side('tv')]).then(([m, t]) => interleave(m, t, cap))
          : side(media).then((r) => r.slice(0, cap))
      run
        .then((r) => {
          if (stale) return
          setResults(r)
          // One side down still shows the other; nothing at all is a failure.
          setFailed(missed && r.length === 0)
          setAnswered(missed ? null : inputs)
        })
        .finally(() => {
          if (!stale) setSearching(false)
        })
    }, 350)
    return () => {
      stale = true
      clearTimeout(timer)
    }
    // streaming is read through filterKey (its picks, not the object's
    // identity); `answered` is read as it stood, since settling must not run
    // the search again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, media, enabled, filterKey, cap, attempt])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  return { results, searching, failed, settled: answered === inputs, retry }
}
