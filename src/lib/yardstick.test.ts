import { describe, expect, it } from 'vitest'
import { anchorFor, anchorLine, markKey, newestPerTitle, type Mark } from './yardstick'

const mark = (key: string, at: string, scores: Record<string, number>): Mark => ({
  key, name: key, posterPath: null, scores, at,
})
const marks = newestPerTitle([
  mark('Hereditary', '2026-10-07', { fearFactor: 9, story: 7 }),
  mark('The Substance', '2026-12-09', { fearFactor: 6, story: 6 }),
  mark('Alien', '2026-08-01', { fearFactor: 9 }),
  mark('Paddington 2', '2026-09-23', { story: 9 }),
])

describe('the yardstick', () => {
  it('shows the most recent film with exactly that number', () => {
    expect(anchorFor(marks, 'fearFactor', 9)).toMatchObject({ kind: 'exact', film: { name: 'Hereditary' } })
  })
  it('shows the nearest film either side when there is no match', () => {
    const a = anchorFor(marks, 'fearFactor', 7)!
    expect(a).toMatchObject({ kind: 'between', below: { name: 'The Substance' }, above: { name: 'Hereditary' } })
    expect(anchorLine(a)).toBe('You gave The Substance 6, Hereditary 9.')
  })
  it('says so when the number is past everything you have given', () => {
    expect(anchorLine(anchorFor(marks, 'fearFactor', 10)!)).toBe('Your highest yet. Hereditary got 9.')
    expect(anchorLine(anchorFor(marks, 'fearFactor', 2)!)).toBe('Your lowest yet. The Substance got 6.')
  })
  it('stays silent under three films, and never reads a missing score as zero', () => {
    expect(anchorFor(marks, 'humor', 5)).toBeNull()
    expect(anchorFor(marks.slice(0, 2), 'fearFactor', 9)).toBeNull()
  })
  it('leaves out the film being scored, floor included', () => {
    expect(anchorFor(marks, 'fearFactor', 9, 'Hereditary')).toBeNull()
    expect(anchorFor(marks, 'story', 7, 'Alien')).toMatchObject({ kind: 'exact', film: { name: 'Hereditary' } })
  })
  it('counts a re-rated title once, at its newest score', () => {
    const twice = newestPerTitle([...marks, mark('Alien', '2026-12-20', { fearFactor: 7 })])
    expect(twice.filter((m) => m.key === 'Alien')).toHaveLength(1)
    expect(anchorFor(twice, 'fearFactor', 7)).toMatchObject({ kind: 'exact', film: { name: 'Alien' } })
  })
  it('keys a season apart from its show, and a manual title by its row', () => {
    const show = { titleId: 'a', tmdbId: 10, mediaType: 'tv' as const }
    expect(markKey(show)).toBe('tv:10')
    expect(markKey({ ...show, part: { season: 2, episode: null } })).toBe('tv:10:s2')
    expect(markKey({ ...show, part: { season: 2, episode: 3 } })).toBe('tv:10:s2e3')
    expect(markKey({ titleId: 'a', tmdbId: null, mediaType: 'movie' })).toBe('id:a')
  })
})
