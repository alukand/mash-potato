// The Shape (20261223120000): each member draws the film as one line, opening
// to credits, "had me" at the top and "lost me" at the bottom. The Reveal lays
// the lines over each other and says in one sentence where they parted.
//
// Pure: stroke in, 24 samples out; lines in, sentence out. Who may see whose
// line is decided server-side (round_line_state), never here.

export const LINE_SAMPLES = 24
/** A stroke has to cross this much of the strip before it is a line. */
export const LINE_MIN_SPAN = 0.6

/** Mirrors `round_line_state`. */
export interface RoundLines {
  mine: number[] | null
  /** How many others have drawn: only once revealed, scored, and not drawn yourself. */
  waiting: number | null
  /** Everyone's, yours included: only once you have drawn yours. */
  lines: { memberId: string; points: number[] }[] | null
}

function samples(v: unknown): number[] | null {
  return Array.isArray(v) && v.length === LINE_SAMPLES && v.every((n) => typeof n === 'number') ? v : null
}

export function parseRoundLines(raw: unknown): RoundLines {
  const r = (raw ?? {}) as Record<string, unknown>
  return {
    mine: samples(r.mine),
    waiting: typeof r.waiting === 'number' ? r.waiting : null,
    lines: Array.isArray(r.lines)
      ? r.lines.flatMap((l: { member_id?: unknown; points?: unknown }) => {
          const points = samples(l?.points)
          return points && typeof l.member_id === 'string' ? [{ memberId: l.member_id, points }] : []
        })
      : null,
  }
}

// ---- drawing ----------------------------------------------------------------

/** Samples touched so far; null = the finger has not been there yet. */
export type Stroke = (number | null)[]
export const emptyStroke = (): Stroke => Array<number | null>(LINE_SAMPLES).fill(null)

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const sampleAt = (x: number) => Math.round(clamp(x, 0, 1) * (LINE_SAMPLES - 1))
const heightAt = (y: number) => Math.round(clamp(1 - y, 0, 1) * 100)

/**
 * Carry the stroke from one pointer position to the next, both 0..1 with y
 * down. Fast fingers skip samples, so everything between is interpolated;
 * going back over a stretch redraws it.
 */
export function extendStroke(
  stroke: Stroke,
  from: { x: number; y: number } | null,
  to: { x: number; y: number },
): Stroke {
  const next = [...stroke]
  const b = sampleAt(to.x)
  next[b] = heightAt(to.y)
  if (!from) return next
  const a = sampleAt(from.x)
  const ha = heightAt(from.y)
  const step = Math.sign(b - a)
  for (let i = a + step; step !== 0 && i !== b; i += step) {
    next[i] = Math.round(ha + ((next[b]! - ha) * (i - a)) / (b - a))
  }
  return next
}

/** The finished line, or null when the stroke did not cross enough of the film. */
export function finishStroke(stroke: Stroke): number[] | null {
  const first = stroke.findIndex((v) => v !== null)
  if (first < 0) return null
  // not findLastIndex: iOS 15.0 to 15.3 does not have it
  let last = LINE_SAMPLES - 1
  while (stroke[last] === null) last--
  if ((last - first) / (LINE_SAMPLES - 1) < LINE_MIN_SPAN) return null
  const out: number[] = []
  let held = stroke[first]!
  for (let i = 0; i < LINE_SAMPLES; i++) {
    held = stroke[i] ?? held
    out.push(held)
  }
  return out
}

/** A line from five heights: how it is set by keyboard or screen reader. */
export function lineFromStops(stops: number[]): number[] {
  return Array.from({ length: LINE_SAMPLES }, (_, i) => {
    const at = (i / (LINE_SAMPLES - 1)) * (stops.length - 1)
    const lo = Math.floor(at)
    const hi = Math.min(stops.length - 1, lo + 1)
    return Math.round(stops[lo] + (stops[hi] - stops[lo]) * (at - lo))
  })
}

/** Five heights read off a line, for those same controls. */
export function stopsFromLine(points: number[], count = 5): number[] {
  return Array.from({ length: count }, (_, i) => points[Math.round((i / (count - 1)) * (points.length - 1))])
}

/** The two control heights between sample i and the next (Catmull-Rom). They
 *  stay inside 0..100, so a peak never bulges out of the strip. */
function controls(p: number[], i: number): [number, number] {
  const before = p[Math.max(0, i - 1)]
  const after = p[Math.min(p.length - 1, i + 2)]
  return [clamp(p[i] + (p[i + 1] - before) / 6, 0, 100), clamp(p[i + 1] - (after - p[i]) / 6, 0, 100)]
}

const px = (n: number) => n.toFixed(1)

/** Smooth SVG path through the samples, in a w by h box. */
export function linePath(points: number[], w: number, h: number): string {
  const step = w / (points.length - 1)
  const y = (v: number) => px((1 - v / 100) * h)
  let d = `M0.0 ${y(points[0])}`
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = controls(points, i)
    d += `C${px((i + 1 / 3) * step)} ${y(a)} ${px((i + 2 / 3) * step)} ${y(b)} ${px((i + 1) * step)} ${y(points[i + 1])}`
  }
  return d
}

const FINE = 6

/** The curve `linePath` draws, as heights six to a sample. */
function curve(p: number[]): number[] {
  const out: number[] = []
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b] = controls(p, i)
    for (let s = 0; s < FINE; s++) {
      const t = s / FINE
      const u = 1 - t
      out.push(u ** 3 * p[i] + 3 * u * u * t * a + 3 * u * t * t * b + t ** 3 * p[i + 1])
    }
  }
  out.push(p[p.length - 1])
  return out
}

/**
 * Where the faces stand at the ends of the lines, 0 to 100 down the strip: each
 * by its own line, and `gap` from the next so none hides another. More faces
 * than fit that far apart share the height out evenly, so every one of them
 * still has a part you can touch.
 */
export function spreadEnds(ends: number[], gap: number): number[] {
  const apart = Math.min(gap, 100 / Math.max(1, ends.length - 1))
  const order = ends.map((_, i) => i).sort((a, b) => ends[a] - ends[b])
  const at = [...ends]
  let least = 0
  for (const i of order) {
    at[i] = Math.max(at[i], least)
    least = at[i] + apart
  }
  // back up from the floor, for the ones that were pushed through it
  let most = 100
  for (const i of order.reverse()) {
    at[i] = Math.min(at[i], most)
    most = at[i] - apart
  }
  return at
}

// ---- the sentence -----------------------------------------------------------

/** Thirds within this many points of each other are "together"... */
const TOGETHER = 25
/** ...and past this many they are "apart". In between, neither is claimed. */
const APART = 40
/** How far one member sits from the rest before the split has a name on it. */
const BREAKAWAY = 30

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
const spread = (v: number[]) => Math.max(...v) - Math.min(...v)

export interface ShapeLine {
  memberId: string
  /** How the sentence names them; the viewer is "you". */
  name: string
  points: number[]
}

export interface ShapeVerdict {
  text: string
  /** The member the split is about, if it is about one. */
  memberId: string | null
}

/** Who left the others in this third, when it is plainly one person. */
function breakaway(lines: ShapeLine[], third: number[]): { line: ShapeLine; up: boolean } | null {
  if (lines.length < 3) return null
  for (let i = 0; i < lines.length; i++) {
    const others = third.filter((_, j) => j !== i)
    const gap = third[i] - mean(others)
    if (Math.abs(gap) >= BREAKAWAY && spread(others) <= TOGETHER) return { line: lines[i], up: gap > 0 }
  }
  return null
}

/**
 * One sentence about the lines. It speaks in opening, middle and ending: a
 * drawing from memory cannot carry a minute mark.
 */
export function shapeVerdict(lines: ShapeLine[], mediaType: 'movie' | 'tv'): ShapeVerdict | null {
  if (lines.length === 0) return null
  const thirds = [0, 1, 2].map((t) => lines.map((l) => mean(l.points.slice(t * 8, t * 8 + 8))))
  const say = (text: string, memberId: string | null = null): ShapeVerdict => ({ text, memberId })

  if (lines.length === 1) {
    const change = thirds[2][0] - thirds[0][0]
    if (change >= TOGETHER) return say('Slow start, strong finish.')
    if (change <= -TOGETHER) return say('Strong start, weak finish.')
    return say('Steady all the way.')
  }

  const gaps = thirds.map(spread)
  const together = gaps.map((g) => g <= TOGETHER)
  const apart = gaps.map((g) => g >= APART)

  if (together.every(Boolean)) return say('Same ride, start to finish.')
  if (apart.every(Boolean)) {
    return say(`You did not watch the same ${mediaType === 'tv' ? 'show' : 'film'}.`)
  }
  if (together[0] && apart[1] && together[2]) return say('Split in the middle. Together by the end.')
  if (together[0] && (apart[1] || apart[2])) {
    const where = apart[1] ? 1 : 2
    const opener = where === 1 ? 'Together at the start.' : 'Together until the ending.'
    const one = breakaway(lines, thirds[where])
    if (!one) return say(`${opener} Then you split.`)
    const who = one.line.name
    return say(`${opener} Then it ${one.up ? `won ${who} over` : `lost ${who}`}.`, one.line.memberId)
  }
  if (apart[0] && together[2]) return say('Apart at the start. Together by the end.')
  return say('Close, with a few bumps.')
}

/**
 * The ground between the two sides of a split, as one closed shape: from where
 * their lines part to where they meet again. Null when the group never came
 * apart, or came apart evenly with no two sides to stand between.
 */
export function splitWedge(lines: number[][], w: number, h: number): string | null {
  if (lines.length < 2) return null
  const apart = [0, 1, 2].filter((t) => spread(lines.map((l) => mean(l.slice(t * 8, t * 8 + 8)))) >= APART)
  if (apart.length === 0) return null
  const curves = lines.map(curve)
  const n = curves[0].length
  // The sides, told apart where the gap between two neighbours is widest.
  let widest = { gap: TOGETHER, at: -1, above: [] as number[] }
  for (let i = 0; i < n; i++) {
    if (!apart.includes(Math.min(2, Math.floor((i / n) * 3)))) continue
    const order = curves.map((_, k) => k).sort((a, b) => curves[b][i] - curves[a][i])
    for (let j = 1; j < order.length; j++) {
      const gap = curves[order[j - 1]][i] - curves[order[j]][i]
      if (gap > widest.gap) widest = { gap, at: i, above: order.slice(0, j) }
    }
  }
  if (widest.at < 0) return null
  const roof = (i: number) => Math.min(...widest.above.map((k) => curves[k][i]))
  const floor = (i: number) => Math.max(...curves.flatMap((c, k) => (widest.above.includes(k) ? [] : [c[i]])))
  let from = widest.at
  let to = widest.at
  while (from > 0 && roof(from - 1) > floor(from - 1)) from--
  while (to < n - 1 && roof(to + 1) > floor(to + 1)) to++
  const at = (i: number, v: number) => `${px((i / (n - 1)) * w)} ${px((1 - v / 100) * h)}`
  const span = Array.from({ length: to - from + 1 }, (_, k) => from + k)
  return `M${[...span.map((i) => at(i, roof(i))), ...span.reverse().map((i) => at(i, floor(i)))].join('L')}Z`
}
