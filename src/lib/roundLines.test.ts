import { describe, expect, it } from 'vitest'
import {
  LINE_SAMPLES, emptyStroke, extendStroke, finishStroke, lineFromStops, linePath, parseRoundLines,
  shapeVerdict, splitWedge, spreadEnds, stopsFromLine,
} from './roundLines'

/** A line that holds one height per third. */
const thirds = (a: number, b: number, c: number) => [...Array(8).fill(a), ...Array(8).fill(b), ...Array(8).fill(c)]
const line = (name: string, points: number[]) => ({ memberId: name, name, points })
const say = (...lines: ReturnType<typeof line>[]) => shapeVerdict(lines, 'movie')

describe('drawing', () => {
  it('fills the samples a fast finger skips', () => {
    let s = extendStroke(emptyStroke(), null, { x: 0, y: 1 })
    s = extendStroke(s, { x: 0, y: 1 }, { x: 1, y: 0 })
    const done = finishStroke(s)!
    expect(done).toHaveLength(LINE_SAMPLES)
    expect(done[0]).toBe(0)
    expect(done[23]).toBe(100)
    expect(done.every((v, i) => i === 0 || v > done[i - 1])).toBe(true)
  })
  it('lets you go back and redraw a stretch', () => {
    let s = extendStroke(emptyStroke(), null, { x: 0, y: 0.5 })
    s = extendStroke(s, { x: 0, y: 0.5 }, { x: 1, y: 0.5 })
    s = extendStroke(s, { x: 1, y: 0.5 }, { x: 0.5, y: 0 })
    expect(finishStroke(s)![12]).toBeGreaterThan(90)
    expect(finishStroke(s)![4]).toBe(50)
  })
  it('refuses a dab, and stretches the ends of a real stroke', () => {
    expect(finishStroke(emptyStroke())).toBeNull()
    let s = extendStroke(emptyStroke(), null, { x: 0.2, y: 0.4 })
    expect(finishStroke(s)).toBeNull()
    s = extendStroke(s, { x: 0.2, y: 0.4 }, { x: 0.9, y: 0.1 })
    const done = finishStroke(s)!
    expect(done[0]).toBe(60)
    expect(done[23]).toBe(90)
  })
  it('stays inside 0 to 100 however far the finger strays', () => {
    let s = extendStroke(emptyStroke(), null, { x: -2, y: -3 })
    s = extendStroke(s, { x: -2, y: -3 }, { x: 4, y: 9 })
    expect(finishStroke(s)!.every((v) => v >= 0 && v <= 100 && Number.isInteger(v))).toBe(true)
  })
  it('round-trips the five stops used by keyboards and screen readers', () => {
    const l = lineFromStops([10, 40, 90, 60, 20])
    expect(l).toHaveLength(LINE_SAMPLES)
    expect([l[0], l[23]]).toEqual([10, 20])
    expect(stopsFromLine(l)[2]).toBeGreaterThan(80)
  })
  it('draws a path that never leaves the strip', () => {
    const d = linePath(thirds(100, 0, 100), 230, 100)
    expect(d.startsWith('M0.0 0.0')).toBe(true)
    const ys = [...d.matchAll(/-?[\d.]+ (-?[\d.]+)/g)].map((m) => Number(m[1]))
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...ys)).toBeLessThanOrEqual(100)
  })
})

describe('the sentence', () => {
  const steady = line('Ana', thirds(70, 70, 75))
  it('reads one line on its own', () => {
    expect(say(line('a', thirds(30, 50, 55)))!.text).toBe('Slow start, strong finish.')
    expect(say(line('a', thirds(80, 60, 55)))!.text).toBe('Strong start, weak finish.')
    expect(say(steady)!.text).toBe('Steady all the way.')
  })
  it('names the one it lost, and the one it won', () => {
    const crew = [steady, line('Ben', thirds(65, 72, 80))]
    expect(say(...crew, line('Sam', thirds(68, 60, 20)))).toEqual({
      text: 'Together until the ending. Then it lost Sam.', memberId: 'Sam',
    })
    expect(say(line('Ana', thirds(50, 40, 20)), line('Ben', thirds(52, 38, 25)), line('Sam', thirds(48, 50, 90)))!.text)
      .toBe('Together until the ending. Then it won Sam over.')
  })
  it('blames nobody when two people split, or a group splits down the middle', () => {
    expect(say(steady, line('Sam', thirds(68, 60, 20)))).toEqual({
      text: 'Together until the ending. Then you split.', memberId: null,
    })
    expect(say(steady, line('b', thirds(70, 70, 80)), line('c', thirds(70, 60, 20)), line('d', thirds(70, 60, 25)))!.text)
      .toBe('Together until the ending. Then you split.')
  })
  it('says where it came apart', () => {
    expect(say(steady, line('b', thirds(72, 70, 78)), line('Sam', thirds(68, 20, 20)))!.text)
      .toBe('Together at the start. Then it lost Sam.')
    expect(say(steady, line('b', thirds(70, 20, 75)))!.text).toBe('Split in the middle. Together by the end.')
    expect(say(steady, line('b', thirds(20, 40, 75)))!.text).toBe('Apart at the start. Together by the end.')
  })
  it('knows the same ride from a different film', () => {
    expect(say(steady, line('b', thirds(60, 60, 60)))!.text).toBe('Same ride, start to finish.')
    const other = line('b', thirds(10, 10, 10))
    expect(say(steady, other)!.text).toBe('You did not watch the same film.')
    expect(shapeVerdict([steady, other], 'tv')!.text).toBe('You did not watch the same show.')
  })
  it('claims nothing in the grey zone between together and apart', () => {
    expect(say(steady, line('b', thirds(70, 40, 45)))!.text).toBe('Close, with a few bumps.')
  })
  it('sits exactly on its thresholds', () => {
    expect(say(line('a', thirds(50, 50, 50)), line('b', thirds(75, 75, 75)))!.text).toBe('Same ride, start to finish.')
    expect(say(line('a', thirds(50, 50, 30)), line('b', thirds(50, 50, 70)))!.text)
      .toBe('Together until the ending. Then you split.')
    expect(say(line('a', thirds(50, 50, 30)), line('b', thirds(50, 50, 69)))!.text).toBe('Close, with a few bumps.')
  })
  it('has nothing to say about no lines', () => expect(say()).toBeNull())
})

describe('reading the server', () => {
  it('drops anything malformed instead of drawing it', () => {
    expect(parseRoundLines(null)).toEqual({ mine: null, waiting: null, lines: null })
    const good = thirds(1, 2, 3)
    expect(parseRoundLines({ mine: [1, 2], waiting: 2, lines: null })).toEqual({ mine: null, waiting: 2, lines: null })
    expect(parseRoundLines({ mine: good, lines: [{ member_id: 'a', points: good }, { member_id: 'b', points: [1] }] }).lines)
      .toEqual([{ memberId: 'a', points: good }])
  })
})

describe('the faces at the ends', () => {
  const closest = (at: number[]) => {
    const s = [...at].sort((a, b) => a - b)
    return Math.min(...s.slice(1).map((v, i) => v - s[i]))
  }
  it('leaves faces with room by their own lines', () => {
    expect(spreadEnds([80, 10, 40], 10)).toEqual([80, 10, 40])
    expect(spreadEnds([50], 10)).toEqual([50])
    expect(spreadEnds([], 10)).toEqual([])
  })
  it('parts the ones that would hide each other, top and bottom', () => {
    expect(spreadEnds([50, 50, 50], 10)).toEqual([50, 60, 70])
    expect(spreadEnds([100, 98, 100], 10)).toEqual([90, 80, 100])
    expect(spreadEnds([0, 0, 95], 10)).toEqual([0, 10, 95])
  })
  it('never stacks two, however many there are', () => {
    for (const n of [12, 13, 20, 30]) {
      const at = spreadEnds(Array(n).fill(100), 9.45)
      expect(closest(at)).toBeCloseTo(100 / Math.max(n - 1, 100 / 9.45), 5)
      expect(Math.min(...at)).toBeGreaterThanOrEqual(-1e-9)
      expect(Math.max(...at)).toBeLessThanOrEqual(100)
    }
  })
})

describe('the split, as a shape', () => {
  const xs = (d: string) => [...d.matchAll(/(-?[\d.]+) -?[\d.]+/g)].map((m) => Number(m[1]))
  const ys = (d: string) => [...d.matchAll(/-?[\d.]+ (-?[\d.]+)/g)].map((m) => Number(m[1]))
  const top = thirds(70, 72, 90)
  const left = thirds(68, 60, 15)

  it('opens where they part and runs to the credits', () => {
    const d = splitWedge([top, thirds(66, 74, 84), left], 230, 100)!
    expect(d.endsWith('Z')).toBe(true)
    expect(Math.max(...xs(d))).toBe(230)
    // bounded by the nearest of the others above, and by the one who left below
    expect(Math.min(...ys(d))).toBeGreaterThanOrEqual(10)
    // (the smooth line dips a little past 85 at a hard corner, and so does this)
    expect(Math.max(...ys(d))).toBeGreaterThanOrEqual(85)
    expect(Math.max(...ys(d))).toBeLessThan(90)
  })
  it('closes again when they come back together', () => {
    const d = splitWedge([thirds(60, 90, 50), thirds(62, 20, 55)], 230, 100)!
    expect(Math.min(...xs(d))).toBeGreaterThan(20)
    expect(Math.max(...xs(d))).toBeLessThan(210)
  })
  it('is not there when nobody left, or when there are no two sides', () => {
    expect(splitWedge([top], 230, 100)).toBeNull()
    expect(splitWedge([thirds(70, 70, 70), thirds(60, 66, 72)], 230, 100)).toBeNull()
    expect(splitWedge([20, 40, 60, 80].map((v) => thirds(v, v, v)), 230, 100)).toBeNull()
  })
})
