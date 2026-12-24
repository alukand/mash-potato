import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import { posterUrl } from './api'
import { filmPalette, HOUSE_HUE, hueOfPixels } from './filmColour'
import type { FilmHue } from './filmColour'

// The page's ground: which film it takes its colour from, and whether the
// lights are up. One screen owns it at a time (`useGround`); under every
// screen lies the HOUSE film, the last night you were part of, so the app stays
// the colour of what you watched until the next one starts.

export type Lights = 'down' | 'up'

// ---- reading a poster's colour, once per poster ----------------------------

const HUES_KEY = 'mp.filmHues'
const KEEP = 240
const hues = new Map<string, FilmHue>()
const pending = new Map<string, Promise<FilmHue | undefined>>()
const listeners = new Set<() => void>()

try {
  const saved: unknown = JSON.parse(localStorage.getItem(HUES_KEY) ?? '[]')
  if (Array.isArray(saved)) {
    for (const row of saved) {
      if (Array.isArray(row) && typeof row[0] === 'string' && (row[1] === null || typeof row[1] === 'number')) {
        hues.set(row[0], row[1])
      }
    }
  }
} catch {
  // storage off or mangled: colours are read again, nothing else is lost
}

function remember(path: string, hue: FilmHue) {
  hues.delete(path)
  hues.set(path, hue)
  while (hues.size > KEEP) hues.delete(hues.keys().next().value as string)
  try {
    localStorage.setItem(HUES_KEY, JSON.stringify([...hues]))
  } catch {
    // full or blocked: the in-memory copy still serves this visit
  }
  listeners.forEach((l) => l())
}

const W = 46
const H = 69

/** Reads one poster. Undefined when it could not be read, which is not "grey". */
function readHue(path: string): Promise<FilmHue | undefined> {
  const known = hues.get(path)
  if (known !== undefined) return Promise.resolve(known)
  const running = pending.get(path)
  if (running) return running
  const work = (async () => {
    try {
      const img = new Image()
      // image.tmdb.org allows any origin, but only says so to a request that
      // asks. The query keeps this one apart from a thumbnail the page cached
      // without asking, which would fail here.
      img.crossOrigin = 'anonymous'
      img.src = `${posterUrl(path, 'w92')}?canvas`
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = W
      canvas.height = H
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return undefined
      ctx.drawImage(img, 0, 0, W, H)
      const hue = hueOfPixels(ctx.getImageData(0, 0, W, H).data)
      remember(path, hue)
      return hue
    } catch {
      return undefined
    } finally {
      pending.delete(path)
    }
  })()
  pending.set(path, work)
  return work
}

/** A poster's hue for something drawn once (the share card): the house's when it cannot be read. */
export async function filmHueOf(posterPath: string | null): Promise<FilmHue> {
  const hue = posterPath ? await readHue(posterPath) : undefined
  return hue === undefined ? HOUSE_HUE : hue
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** A poster's hue; undefined until it has been read (or when there is no poster). */
export function useFilmHue(posterPath: string | null | undefined): FilmHue | undefined {
  const hue = useSyncExternalStore(subscribe, () => (posterPath ? hues.get(posterPath) : undefined))
  useEffect(() => {
    if (posterPath) void readHue(posterPath)
  }, [posterPath])
  return hue
}

// ---- the tones, as custom properties ----------------------------------------

/** The film's tones for an element; index.css turns them into the tokens. */
export function filmVars(hue: FilmHue): CSSProperties {
  const p = filmPalette(hue)
  return {
    '--dim': p.dim,
    '--deep': p.deep,
    '--raise': p.raise,
    '--lit': p.lit,
    '--step': p.step,
    '--ink': p.ink,
    '--light': p.light,
    '--muted-dim': p.mutedDim,
    '--muted-lit': p.mutedLit,
    '--line-dim': p.lineDim,
    '--line-lit': p.lineLit,
    '--alert-dim': p.alertDim,
    '--alert-lit': p.alertLit,
    '--lit-accent': p.litAccent,
    '--lit-on-accent': p.litOnAccent,
  } as CSSProperties
}

// ---- the page ----------------------------------------------------------------

interface Claim {
  hue: FilmHue | undefined
  lights: Lights
}

const HOUSE_KEY = 'mp.houseFilm'
let house: string | null = null
try {
  house = localStorage.getItem(HOUSE_KEY)
} catch {
  // storage off: the house teal
}
const claims: Claim[] = []
let painted = ''

function paint() {
  const claim = claims[claims.length - 1]
  const houseHue = house ? hues.get(house) : undefined
  // A film still being read keeps the house colour: one change, not two.
  const hue = claim?.hue !== undefined ? claim.hue : houseHue !== undefined ? houseHue : HOUSE_HUE
  const lights = claim?.lights ?? 'down'
  const next = `${hue}:${lights}`
  if (next === painted) return
  painted = next
  const root = document.documentElement
  const vars = filmVars(hue)
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, String(value))
  root.classList.toggle('mp-up', lights === 'up')
  // the browser's own bars, where there are any
  const p = filmPalette(hue)
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', lights === 'up' ? p.lit : p.dim)
}

/** Before the first render, so a returning member never sees the wrong colour. */
export function startGround() {
  paint()
  if (house) void readHue(house)
  listeners.add(paint)
}

/** The film the whole app rests in. Null (signed out) is the house teal. */
export function setHouseFilm(posterPath: string | null) {
  if (posterPath === house) return
  house = posterPath
  try {
    if (posterPath) localStorage.setItem(HOUSE_KEY, posterPath)
    else localStorage.removeItem(HOUSE_KEY)
  } catch {
    // storage off: it still holds for this visit
  }
  paint()
  if (posterPath) void readHue(posterPath)
}

/**
 * This screen's ground, for as long as it is mounted. Pass the film's poster,
 * or undefined while it is not known yet (the house colour holds until then).
 */
export function useGround(posterPath: string | null | undefined, lights: Lights = 'down') {
  const hue = useFilmHue(posterPath)
  useLayoutEffect(() => {
    const claim: Claim = { hue, lights }
    claims.push(claim)
    paint()
    return () => {
      claims.splice(claims.indexOf(claim), 1)
      // A sibling screen may be claiming in this same commit; let it, so the
      // page never flashes the house colour in between.
      queueMicrotask(paint)
    }
  }, [hue, lights])
}
