import { describe, expect, it } from 'vitest'
import { scoreWord } from './scoreWord'

describe('scoreWord', () => {
  it('has a word for every number on the scale', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(scoreWord)).toEqual([
      'brutal', 'brutal', 'rough', 'rough', 'fine', 'fine', 'great', 'great', 'all-timer', 'all-timer',
    ])
  })
})
