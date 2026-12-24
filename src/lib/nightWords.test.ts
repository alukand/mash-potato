import { describe, expect, it } from 'vitest'
import { listNames, nightWhen, sentences, timeLeft } from './nightWords'

describe('listNames', () => {
  it('reads like a sentence at every length', () => {
    expect(listNames([])).toBe('')
    expect(listNames(['Val'])).toBe('Val')
    expect(listNames(['Val', 'Vic'])).toBe('Val and Vic')
    expect(listNames(['Val', 'Vic', 'Theo'])).toBe('Val, Vic and Theo')
    expect(listNames(['Val', 'Vic', 'Theo', 'Ana'])).toBe('Val, Vic and 2 more')
    expect(listNames(['Val', 'Vic', 'Theo'], 2)).toBe('Val and 2 more')
  })
})

describe('timeLeft', () => {
  it('says hours, then minutes, and never zero', () => {
    expect(timeLeft(20 * 3_600_000 + 5)).toBe('20 hours')
    expect(timeLeft(3_600_000)).toBe('1 hour')
    expect(timeLeft(40 * 60_000)).toBe('40 minutes')
    expect(timeLeft(10)).toBe('1 minute')
  })
})

describe('nightWhen', () => {
  const now = new Date(2026, 11, 23, 20, 0)
  const at = (y: number, m: number, d: number, h = 21) => new Date(y, m, d, h).toISOString()
  it('counts calendar nights, not hours', () => {
    expect(nightWhen(at(2026, 11, 23, 1), now)).toBe('Tonight')
    expect(nightWhen(at(2026, 11, 22, 23), now)).toBe('Last night')
    expect(nightWhen(at(2026, 11, 20), now)).toBe(new Date(2026, 11, 20).toLocaleDateString(undefined, { weekday: 'long' }))
  })
  it('gives a date once a weekday would be a guess, with the year when it is another one', () => {
    expect(nightWhen(at(2026, 11, 1), now)).not.toContain('2026')
    expect(nightWhen(at(2025, 11, 1), now)).toContain('2025')
  })
})

describe('sentences', () => {
  it('gives each its own line, and keeps every word', () => {
    expect(sentences('United on Acting. Split over Pacing.')).toEqual(['United on Acting.', 'Split over Pacing.'])
    expect(sentences('Same wavelength, every category.')).toEqual(['Same wavelength, every category.'])
    expect(sentences('')).toEqual([''])
  })
})
