import { describe, it, expect } from 'vitest'
import { isStaleDraft, parseScoreDraft } from './scoreDraft'

describe('parseScoreDraft', () => {
  it('returns null for nothing, junk, and the wrong shape', () => {
    expect(parseScoreDraft(null)).toBeNull()
    expect(parseScoreDraft('')).toBeNull()
    expect(parseScoreDraft('{not json')).toBeNull()
    expect(parseScoreDraft('"a string"')).toBeNull()
    expect(parseScoreDraft('{"oneLiner":"no scores"}')).toBeNull()
    expect(parseScoreDraft('{"scores":null}')).toBeNull()
  })

  it('keeps the scores and both texts', () => {
    const raw = JSON.stringify({
      scores: { story: 8, acting: 6.5 },
      oneLiner: 'Loud and proud.',
      take: 'The third act earns it.',
      at: 1,
    })
    expect(parseScoreDraft(raw)).toEqual({
      scores: { story: 8, acting: 6.5 },
      oneLiner: 'Loud and proud.',
      take: 'The third act earns it.',
    })
  })

  it('drops anything that is not a 1 to 10 number', () => {
    const raw = JSON.stringify({
      scores: { story: 8, acting: '9', visuals: 0, sound: 11, pacing: null, humor: 10 },
    })
    expect(parseScoreDraft(raw)).toEqual({
      scores: { story: 8, humor: 10 },
      oneLiner: '',
      take: '',
    })
  })

  it('treats non-string texts as empty', () => {
    const raw = JSON.stringify({ scores: {}, oneLiner: 4, take: { body: 'x' } })
    expect(parseScoreDraft(raw)).toEqual({ scores: {}, oneLiner: '', take: '' })
  })
})

describe('isStaleDraft', () => {
  const DAY = 24 * 60 * 60 * 1000
  const now = 100 * DAY

  it('keeps a draft from this month', () => {
    expect(isStaleDraft(JSON.stringify({ scores: {}, at: now - 29 * DAY }), now)).toBe(false)
  })

  it('throws away an old, undated or unreadable draft', () => {
    expect(isStaleDraft(JSON.stringify({ scores: {}, at: now - 31 * DAY }), now)).toBe(true)
    expect(isStaleDraft(JSON.stringify({ scores: {} }), now)).toBe(true)
    expect(isStaleDraft('{nope', now)).toBe(true)
    expect(isStaleDraft(null, now)).toBe(true)
  })
})
