import { useEffect, useSyncExternalStore } from 'react'
import { fetchTitleDetail } from '../lib/api'

// A title's wide image. Rounds and logs only carry the poster, so the backdrop
// is looked up once per title and kept: it almost never changes, and a still
// that pops in on every visit reads as the page loading twice.

const KEY = 'mp.backdrops'
const KEEP = 160
const paths = new Map<string, string | null>()
const pending = new Set<string>()
const listeners = new Set<() => void>()

try {
  const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
  if (Array.isArray(saved)) {
    for (const row of saved) {
      if (Array.isArray(row) && typeof row[0] === 'string' && (row[1] === null || typeof row[1] === 'string')) {
        paths.set(row[0], row[1])
      }
    }
  }
} catch {
  // storage off or mangled: images are looked up again
}

function settle(key: string, path: string | null, keep: boolean) {
  paths.delete(key)
  paths.set(key, path)
  while (paths.size > KEEP) paths.delete(paths.keys().next().value as string)
  if (keep) {
    try {
      localStorage.setItem(KEY, JSON.stringify([...paths].filter(([, v]) => v !== null)))
    } catch {
      // full or blocked: it still serves this visit
    }
  }
  listeners.forEach((l) => l())
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** Undefined while it is being looked up; null when the title has none. */
export function useBackdrop(tmdbId: number | null, mediaType: 'movie' | 'tv'): string | null | undefined {
  const key = tmdbId === null ? null : `${mediaType}:${tmdbId}`
  const path = useSyncExternalStore(subscribe, () => (key === null ? null : paths.get(key)))
  useEffect(() => {
    if (key === null || tmdbId === null || paths.has(key) || pending.has(key)) return
    pending.add(key)
    fetchTitleDetail(tmdbId, mediaType)
      .then((d) => settle(key, d?.backdropPath ?? null, true))
      // no answer: the poster stands in for this visit, and the next one asks again
      .catch(() => settle(key, null, false))
      .finally(() => pending.delete(key))
  }, [key, tmdbId, mediaType])
  return path
}
