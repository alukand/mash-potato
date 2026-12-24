import { describe, expect, it } from 'vitest'
import { contrast, filmPalette, hueOfPixels, lchToHex, rgbToLch } from './filmColour'
import type { FilmHue } from './filmColour'

const HUES: FilmHue[] = [null, ...Array.from({ length: 360 }, (_, i) => i)]

/** The hues that fail a floor, so a failure names them. */
function under(floor: number, pick: (p: ReturnType<typeof filmPalette>) => [string, string]) {
  return HUES.filter((h) => contrast(...pick(filmPalette(h))) < floor)
}

function pixels(...runs: [count: number, r: number, g: number, b: number][]) {
  return runs.flatMap(([n, r, g, b]) => Array.from({ length: n }, () => [r, g, b, 255]).flat())
}

describe('filmPalette keeps every film readable', () => {
  it('body text on each ground, and on the tones laid over it', () => {
    expect(under(7, (p) => [p.light, p.dim])).toEqual([])
    expect(under(7, (p) => [p.light, p.deep])).toEqual([])
    expect(under(5.5, (p) => [p.light, p.raise])).toEqual([])
    expect(under(7, (p) => [p.ink, p.lit])).toEqual([])
    expect(under(5.5, (p) => [p.ink, p.step])).toEqual([])
  })

  it('quiet text and trouble still pass at small sizes', () => {
    expect(under(4.5, (p) => [p.mutedDim, p.raise])).toEqual([])
    expect(under(4.5, (p) => [p.mutedLit, p.lit])).toEqual([])
    expect(under(4.5, (p) => [p.mutedLit, p.step])).toEqual([])
    expect(under(4.5, (p) => [p.alertDim, p.raise])).toEqual([])
    expect(under(4.5, (p) => [p.alertLit, p.step])).toEqual([])
  })

  it('buttons read as buttons: words on them, and them on the page', () => {
    expect(under(7, (p) => [p.ink, p.lit])).toEqual([])
    expect(under(7, (p) => [p.litOnAccent, p.litAccent])).toEqual([])
    expect(under(3, (p) => [p.lit, p.dim])).toEqual([])
  })

  it('is continuous around the wheel, so 359 and 0 are neighbours', () => {
    const a = filmPalette(359)
    const b = filmPalette(0)
    expect(contrast(a.dim, b.dim)).toBeLessThan(1.05)
    expect(contrast(a.lit, b.lit)).toBeLessThan(1.05)
  })
})

describe('hueOfPixels', () => {
  const near = (h: FilmHue, want: number) =>
    h !== null && Math.min(Math.abs(h - want), 360 - Math.abs(h - want)) < 14

  it('reads a flat colour back', () => {
    expect(near(hueOfPixels(pixels([200, 20, 60, 200])), rgbToLch(20, 60, 200)[2])).toBe(true)
  })

  it('a face does not outvote the poster behind it', () => {
    const h = hueOfPixels(pixels([700, 205, 160, 130], [150, 20, 120, 130]))
    expect(near(h, rgbToLch(20, 120, 130)[2])).toBe(true)
  })

  it('black and white is black and white', () => {
    expect(hueOfPixels(pixels([300, 12, 12, 12], [300, 128, 128, 128], [300, 240, 240, 240]))).toBe(null)
    expect(hueOfPixels([])).toBe(null)
  })

  it('a poster with no strong colour is the colour of its cast', () => {
    const night: [number, number, number] = [44, 52, 62]
    expect(near(hueOfPixels(pixels([900, ...night])), rgbToLch(...night)[2])).toBe(true)
  })

  it('a warm winner gives way to a cool runner-up that is nearly as strong', () => {
    // a red hat over a blue coat: the coat, because everything has some orange
    const h = hueOfPixels(pixels([330, 200, 90, 30], [200, 20, 70, 170]))
    expect(near(h, rgbToLch(20, 70, 170)[2])).toBe(true)
    // but a poster that is simply orange stays orange
    expect(near(hueOfPixels(pixels([800, 220, 110, 30], [40, 20, 70, 170])), rgbToLch(220, 110, 30)[2])).toBe(true)
  })

  it('red on both sides of zero counts as one colour', () => {
    const h = hueOfPixels(pixels([200, 214, 20, 70], [200, 220, 30, 60]))
    expect(h).not.toBe(null)
    expect(near(h, 18)).toBe(true)
  })
})

describe('lchToHex', () => {
  it('gives up chroma rather than lightness when a colour does not fit', () => {
    const hex = lchToHex([0.4, 0.4, 150])
    const [L] = rgbToLch(...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]))
    expect(L).toBeCloseTo(0.4, 1)
  })
})
