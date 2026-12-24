import { describe, expect, it } from 'vitest'
import { genreWord, lineup, mix, moreLike } from './discoverShelves'
import type { Kind, Lineup, Shelf } from './discoverShelves'

const NETFLIX = { providerIds: [8], monetization: 'stream' as const }
const all = (l: Lineup): Shelf[] => [...l.trending, ...l.now, ...l.more]
const KINDS: Kind[] = ['both', 'movie', 'tv']

describe('lineup', () => {
  it('opens four shelves at most, so one of your own makes five', () => {
    for (const kind of KINDS) {
      for (const streaming of [null, NETFLIX]) {
        const { trending, now } = lineup(kind, streaming)
        expect(trending.length + now.length).toBeLessThanOrEqual(4)
        expect(trending.length).toBe(kind === 'both' ? 2 : 1)
      }
    }
  })

  it('never lists a name or a key twice', () => {
    for (const kind of KINDS) {
      for (const streaming of [null, NETFLIX]) {
        const shelves = all(lineup(kind, streaming))
        expect(new Set(shelves.map((s) => s.name)).size).toBe(shelves.length)
        expect(new Set(shelves.map((s) => s.key)).size).toBe(shelves.length)
      }
    }
  })

  it('asks only for the side that is chosen', () => {
    for (const side of ['movie', 'tv'] as const) {
      const rows = all(lineup(side, null)).flatMap((s) => s.rows)
      expect(rows.every((r) => r.media === side)).toBe(true)
    }
  })

  it('keeps every film and show row when both are chosen', () => {
    const keys = (kind: Kind) => all(lineup(kind, null)).flatMap((s) => s.rows.map((r) => r.key))
    expect(keys('both').sort()).toEqual([...keys('movie'), ...keys('tv')].sort())
  })

  it('opens theaters for films and the air for shows, and lists the other on All', () => {
    expect(lineup('movie', null).now.map((s) => s.name)).toEqual(['In theaters now', 'Coming soon'])
    expect(lineup('tv', null).now.map((s) => s.name)).toEqual(['On the air now'])
    const both = lineup('both', null)
    expect(both.now.map((s) => s.name)).toEqual(['In theaters now', 'Coming soon'])
    expect(both.more[0].name).toBe('On the air now')
  })

  it('keeps what is playing off the list of what is coming', () => {
    for (const kind of ['both', 'movie'] as const) {
      const [playing, coming] = lineup(kind, null).now.map((s) => s.rows[0])
      expect(coming.not).toEqual(playing)
      expect(playing.not).toBeUndefined()
    }
  })

  it('turns every row into a query on your services, and drops the theaters', () => {
    const line = lineup('both', NETFLIX)
    expect(line.trending.map((s) => s.name)).toEqual(['New and popular films', 'New and popular shows'])
    expect(line.now.map((s) => s.name)).toEqual(['On the air now'])
    for (const row of all(line).flatMap((s) => s.rows)) {
      expect(row.recipe).toMatchObject({ kind: 'discover', filters: { streaming: NETFLIX } })
    }
  })
})

describe('moreLike', () => {
  it('names the title it starts from', () => {
    const shelf = moreLike({ media: 'tv', tmdbId: 95396, name: 'Severance' })
    expect(shelf.name).toBe('Because you rated Severance')
    expect(shelf.rows).toEqual([{ key: 'like:tv:95396', media: 'tv', recipe: { kind: 'like', tmdbId: 95396 } }])
  })
})

describe('mix', () => {
  it('takes turns and then finishes the longer side', () => {
    expect(mix([['a', 'b', 'c'], ['1']])).toEqual(['a', '1', 'b', 'c'])
    expect(mix([['a'], ['1', '2']])).toEqual(['a', '1', '2'])
    expect(mix([['a', 'b']])).toEqual(['a', 'b'])
    expect(mix([])).toEqual([])
  })
})

describe('genreWord', () => {
  it.each([
    ['Science Fiction', 'Science fiction'],
    ['Sci-Fi & Fantasy', 'Sci-fi and fantasy'],
    ['Action & Adventure', 'Action and adventure'],
    ['TV Movie', 'TV movie'],
    ['Drama', 'Drama'],
  ])('writes %s as %s', (tmdb, ours) => {
    expect(genreWord(tmdb)).toBe(ours)
  })
})
