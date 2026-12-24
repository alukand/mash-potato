import { describe, expect, it } from 'vitest'
import { unscored, withScore } from './scoreCard'

const card = [{ key: 'story' }, { key: 'acting' }, { key: 'pacing' }]

describe('unscored', () => {
  it('lists what is missing in card order', () => {
    expect(unscored(card, { acting: 5 }).map((e) => e.key)).toEqual(['story', 'pacing'])
  })
  it('counts a chosen 5 as a score', () => {
    expect(unscored(card, { story: 5, acting: 5, pacing: 5 })).toEqual([])
  })
  it('ignores scores for rows that are not on the card', () => {
    expect(unscored(card, { humor: 9 })).toHaveLength(3)
  })
})

describe('withScore', () => {
  it('sets a row, and takes it back to nothing rather than to a blank entry', () => {
    const before = { story: 7 }
    expect(withScore(before, 'acting', 4)).toEqual({ story: 7, acting: 4 })
    expect(Object.keys(withScore(before, 'story', undefined))).toEqual([])
    expect(before).toEqual({ story: 7 })
  })
})
