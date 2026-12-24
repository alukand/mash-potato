// The Empty Chair (20261223120000): someone missed the night, so the others
// each seal a guess about the missing card. It opens when that card locks.
//
// Pure: parsing and the verdict. Who may guess, and who may read what, is
// decided server-side (round_guess_state). There is deliberately no score for
// guessing well: no tally, no best guesser.

import { memberWeightedScore, type CategoryScores, type RubricWeights } from './scoring'

export type GuessSide = 'higher' | 'lower'

export interface RoundGuess {
  guesserId: string
  targetId: string
  categoryKey: string
  side: GuessSide
  /** The missing card is in, so the envelope is open. */
  open: boolean
}

export interface RoundGuesses {
  /** Members you can still guess about. */
  chairs: string[]
  /** Your own guesses, plus every guess about someone who has now locked in. */
  guesses: RoundGuess[]
  /** Who left a guess about YOU, while your card is still open. Names only. */
  from: string[]
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []

export function parseRoundGuesses(raw: unknown): RoundGuesses {
  const r = (raw ?? {}) as Record<string, unknown>
  return {
    chairs: strings(r.chairs),
    from: strings(r.from),
    guesses: Array.isArray(r.guesses)
      ? r.guesses.flatMap((g: Record<string, unknown>) =>
          typeof g?.guesser_id === 'string' && typeof g.target_id === 'string' &&
          typeof g.category_key === 'string' && (g.side === 'higher' || g.side === 'lower')
            ? [{ guesserId: g.guesser_id, targetId: g.target_id, categoryKey: g.category_key, side: g.side, open: g.open === true }]
            : [],
        )
      : [],
  }
}

export interface GuessVerdict {
  /** The guessed category is (or ties for) the target's top score. */
  topRight: boolean
  /** 'level' when both cards land on the same number: nobody is wrong. */
  side: 'right' | 'wrong' | 'level'
}

const tenth = (n: number) => Math.round(n * 10) / 10

/** Judged on this round's rubric, the way the Reveal shows both numbers. */
export function judgeGuess(
  guess: Pick<RoundGuess, 'categoryKey' | 'side'>,
  target: CategoryScores,
  guesser: CategoryScores,
  weights: RubricWeights,
): GuessVerdict {
  const rated = Object.keys(weights).map((k) => target[k]).filter((v): v is number => typeof v === 'number')
  const theirs = tenth(memberWeightedScore(target, weights))
  const mine = tenth(memberWeightedScore(guesser, weights))
  return {
    topRight: rated.length > 0 && target[guess.categoryKey] === Math.max(...rated),
    side: theirs === mine ? 'level' : (theirs > mine) === (guess.side === 'higher') ? 'right' : 'wrong',
  }
}

/** The verdict in a few words. `label` is the guessed category. */
export function guessVerdictText(v: GuessVerdict, label: string, side: GuessSide): string {
  if (v.side === 'level') return v.topRight ? `Right about ${label}, and dead level overall.` : 'Dead level overall.'
  if (v.topRight && v.side === 'right') return 'Right on both.'
  if (v.topRight) return `Right about ${label}.`
  if (v.side === 'right') return `Right about ${side}.`
  return 'Wrong on both.'
}
