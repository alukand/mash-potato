import { describe, expect, it } from 'vitest'
import { guessVerdictText, judgeGuess, parseRoundGuesses } from './emptyChair'

const weights = { story: 30, acting: 20 }
const mine = { story: 6, acting: 7 } // 6.4

describe('judging a guess', () => {
  it('needs the top category and the right side for both', () => {
    const v = judgeGuess({ categoryKey: 'acting', side: 'lower' }, { story: 2, acting: 9 }, mine, weights)
    expect(v).toEqual({ topRight: true, side: 'right' })
    expect(guessVerdictText(v, 'Acting', 'lower')).toBe('Right on both.')
  })
  it('gives each half its own credit', () => {
    const top = judgeGuess({ categoryKey: 'acting', side: 'higher' }, { story: 2, acting: 9 }, mine, weights)
    expect(guessVerdictText(top, 'Acting', 'higher')).toBe('Right about Acting.')
    const side = judgeGuess({ categoryKey: 'story', side: 'lower' }, { story: 2, acting: 9 }, mine, weights)
    expect(guessVerdictText(side, 'Story', 'lower')).toBe('Right about lower.')
    const none = judgeGuess({ categoryKey: 'story', side: 'higher' }, { story: 2, acting: 9 }, mine, weights)
    expect(guessVerdictText(none, 'Story', 'higher')).toBe('Wrong on both.')
  })
  it('accepts a tie for the top', () => {
    expect(judgeGuess({ categoryKey: 'story', side: 'higher' }, { story: 9, acting: 9 }, mine, weights).topRight).toBe(true)
  })
  it('calls the same shown number level, for either side', () => {
    const same = { story: 6, acting: 7 }
    expect(judgeGuess({ categoryKey: 'acting', side: 'higher' }, same, mine, weights).side).toBe('level')
    expect(judgeGuess({ categoryKey: 'acting', side: 'lower' }, same, mine, weights).side).toBe('level')
    expect(guessVerdictText({ topRight: true, side: 'level' }, 'Acting', 'lower')).toBe('Right about Acting, and dead level overall.')
  })
  it('misses on a category the target never rated', () => {
    expect(judgeGuess({ categoryKey: 'acting', side: 'higher' }, { story: 9 }, mine, weights).topRight).toBe(false)
    expect(judgeGuess({ categoryKey: 'acting', side: 'higher' }, {}, mine, weights).topRight).toBe(false)
  })
})

describe('reading the server', () => {
  it('keeps what is well formed', () => {
    expect(parseRoundGuesses(undefined)).toEqual({ chairs: [], guesses: [], from: [] })
    const g = { guesser_id: 'a', target_id: 'b', category_key: 'story', side: 'lower', open: false }
    expect(parseRoundGuesses({ chairs: ['b', 3], from: ['a'], guesses: [g, { ...g, side: 'sideways' }] })).toEqual({
      chairs: ['b'], from: ['a'],
      guesses: [{ guesserId: 'a', targetId: 'b', categoryKey: 'story', side: 'lower', open: false }],
    })
  })
})
