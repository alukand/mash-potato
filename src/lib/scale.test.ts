import { describe, expect, it } from 'vitest'
import { averageOf, scaleColumns, standsOn } from './scale'

const films = (...scores: number[]) => scores.map((score, id) => ({ id, score }))

describe('standsOn', () => {
  it('rounds the way the number prints, and never leaves the scale', () => {
    expect(standsOn(7.5)).toBe(8)
    expect(standsOn(7.49)).toBe(7)
    expect(standsOn(0.2)).toBe(1)
    expect(standsOn(10)).toBe(10)
  })
})

describe('scaleColumns', () => {
  it('always gives ten columns, in order, with every film on its number', () => {
    const { columns } = scaleColumns(films(8.2, 7.6, 3), 5)
    expect(columns.map((c) => c.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(columns[7].films.map((f) => f.id)).toEqual([0, 1])
    expect(columns[2].films.map((f) => f.id)).toEqual([2])
  })
  it('shows whole posters while they fit', () => {
    expect(scaleColumns(films(8, 8, 8), 5).step).toBe(1)
    expect(scaleColumns([], 5).step).toBe(1)
  })
  it('overlaps them once they do not, and the tallest column still fits', () => {
    const { step, columns } = scaleColumns(films(...Array<number>(17).fill(8), 6, 6), 5)
    expect(step).toBe(0.25)
    expect(1 + (columns[7].drawn.length - 1) * step).toBe(5)
    expect(columns[5].drawn).toHaveLength(2)
  })
  it('drops films it could only draw as lines, but still counts them', () => {
    const { step, columns } = scaleColumns(films(...Array<number>(201).fill(8)), 5)
    expect(columns[7].films).toHaveLength(201)
    expect(step).toBeGreaterThanOrEqual(0.09)
    expect(1 + (columns[7].drawn.length - 1) * step).toBeLessThanOrEqual(5.01)
  })
})

describe('averageOf', () => {
  it('is null with nothing to average, never zero', () => {
    expect(averageOf([])).toBeNull()
    expect(averageOf(films(6, 9))).toBe(7.5)
  })
})
