// Breaking a film's name into lines so it can be set as large as possible.
// Pure: the component measures, this decides.

export interface FittedTitle {
  lines: string[]
  /** px */
  size: number
  /**
   * Even at the smallest size a line is wider than the page: one very long
   * word, or a language written without spaces. It has to wrap where it can.
   */
  wraps: boolean
}

/** Line height used for more than one line; one line sits tighter. */
const LEADING = 0.86
const MIN_SIZE = 30
const MAX_LINES = 5

/**
 * `widths` are each word's width at 100px. Tries every line count and keeps the
 * break that lets the letters be biggest; a tie goes to fewer lines.
 */
export function breakTitle({
  words,
  widths,
  space,
  width,
  maxSize,
  maxHeight,
}: {
  words: string[]
  widths: number[]
  space: number
  width: number
  maxSize: number
  maxHeight: number
}): FittedTitle {
  if (words.length === 0) return { lines: [''], size: maxSize, wraps: false }
  let best: { lines: string[]; size: number; widest: number } | null = null
  for (let count = 1; count <= Math.min(MAX_LINES, words.length); count++) {
    const { breaks, widest } = balance(widths, space, count)
    const size = Math.min(maxSize, (width / widest) * 100, maxHeight / (count * (count === 1 ? 0.8 : LEADING)))
    if (!best || size > best.size + 0.5) {
      best = { lines: breaks.map(([from, to]) => words.slice(from, to).join(' ')), size, widest }
    }
  }
  // rounded down: a hair too wide is a clipped letter
  const size = Math.max(MIN_SIZE, Math.floor(best!.size))
  return { lines: best!.lines, size, wraps: (best!.widest * size) / 100 > width }
}

/** Splits the words into `count` lines so that the widest one is as narrow as it can be. */
function balance(widths: number[], space: number, count: number): { breaks: [number, number][]; widest: number } {
  const n = widths.length
  const line = (from: number, to: number) =>
    widths.slice(from, to).reduce((a, b) => a + b, 0) + space * (to - from - 1)
  // cost[k][i]: the best widest line when the first i words fill k lines
  const cost = Array.from({ length: count + 1 }, () => new Array<number>(n + 1).fill(Infinity))
  const from = Array.from({ length: count + 1 }, () => new Array<number>(n + 1).fill(0))
  cost[0][0] = 0
  for (let k = 1; k <= count; k++) {
    for (let i = k; i <= n; i++) {
      for (let j = k - 1; j < i; j++) {
        const c = Math.max(cost[k - 1][j], line(j, i))
        if (c < cost[k][i]) {
          cost[k][i] = c
          from[k][i] = j
        }
      }
    }
  }
  const breaks: [number, number][] = []
  for (let k = count, i = n; k > 0; k--) {
    breaks.unshift([from[k][i], i])
    i = from[k][i]
  }
  return { breaks, widest: cost[count][n] }
}
