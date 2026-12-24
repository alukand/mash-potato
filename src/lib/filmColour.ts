// House Lights: the film brings the colour. One hue is read off the poster and
// turned into a matched pair of grounds, DIM (lights down: everywhere, and the
// whole of blind scoring) and LIT (lights up: the Reveal), plus the few tones
// that sit on them.
//
// Everything here is pure. `lib/ground.ts` does the canvas and the page.
// Colours are written as hex, not oklch(): the gamut fitting below is what
// makes the contrast promises true, and a browser doing its own clipping (or
// not knowing oklch at all) would quietly break them.

/** What a poster boils down to. `null` hue = a black-and-white film. */
export type FilmHue = number | null

export interface FilmPalette {
  /** Ground with the lights down, one step under it, one step over it. */
  dim: string
  deep: string
  raise: string
  /** Ground with the lights up, and one step under it. */
  lit: string
  step: string
  /** The dark and the light every word is set in. */
  ink: string
  light: string
  /** Quieter words, hairlines and trouble, on each ground. */
  mutedDim: string
  mutedLit: string
  lineDim: string
  lineLit: string
  alertDim: string
  alertLit: string
  /** The strongest button on a lit page, and the words on it. */
  litAccent: string
  litOnAccent: string
}

/** No film yet: the teal the app has always worn. */
export const HOUSE_HUE: FilmHue = 188

type Lch = readonly [number, number, number]
type Rgb = [number, number, number]

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toGamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

/** sRGB bytes to OKLCH. */
export function rgbToLch(r8: number, g8: number, b8: number): [number, number, number] {
  const r = toLinear(r8 / 255)
  const g = toLinear(g8 / 255)
  const b = toLinear(b8 / 255)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360]
}

function lchToLinear([L, C, h]: Lch): Rgb {
  const a = C * Math.cos((h * Math.PI) / 180)
  const b = C * Math.sin((h * Math.PI) / 180)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

/** OKLCH to hex, giving up chroma (never lightness) until it fits sRGB. */
export function lchToHex(lch: Lch): string {
  let [L, C, h] = lch
  L = Math.min(1, Math.max(0, L))
  h = ((h % 360) + 360) % 360
  let rgb = lchToLinear([L, C, h])
  while (C > 0 && rgb.some((v) => v < -0.0005 || v > 1.0005)) {
    C = Math.max(0, C - 0.003)
    rgb = lchToLinear([L, C, h])
  }
  return (
    '#' +
    rgb
      .map((v) => Math.round(toGamma(Math.min(1, Math.max(0, v))) * 255))
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  )
}

/** WCAG contrast between two hex colours. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const x = lum(a)
  const y = lum(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

// Hand-set pairs around the wheel. A formula gives every film the same
// lightness and the yellows go to mud; each of these was looked at.
// [hue read, dim L, dim C, lit L, lit C, lit hue]
const PAIRS: readonly (readonly [number, number, number, number, number, number])[] = [
  [10, 0.4, 0.15, 0.75, 0.165, 8],
  [35, 0.395, 0.135, 0.74, 0.18, 46],
  [58, 0.4, 0.1, 0.79, 0.165, 68],
  [90, 0.385, 0.082, 0.84, 0.17, 92],
  [128, 0.37, 0.1, 0.82, 0.19, 128],
  [155, 0.355, 0.085, 0.8, 0.165, 155],
  [188, 0.35, 0.062, 0.78, 0.125, 186],
  [218, 0.345, 0.07, 0.775, 0.12, 210],
  [255, 0.375, 0.125, 0.77, 0.125, 250],
  [285, 0.375, 0.15, 0.77, 0.135, 288],
  [325, 0.385, 0.145, 0.77, 0.165, 330],
]

function pairAt(hue: number) {
  const h = ((hue % 360) + 360) % 360
  const last = PAIRS[PAIRS.length - 1]
  const at = PAIRS.findIndex((p) => p[0] > h)
  // before the first anchor and after the last one is the same wrap
  const from = at <= 0 ? last : PAIRS[at - 1]
  const to = at < 0 ? PAIRS[0] : PAIRS[at]
  const span = (to[0] - from[0] + 360) % 360
  const t = ((h - from[0] + 360) % 360) / span
  const mix = (i: number) => from[i] + (to[i] - from[i]) * t
  const litTurn = ((to[5] - from[5] + 540) % 360) - 180
  return {
    h,
    dimL: mix(1),
    dimC: mix(2),
    litL: mix(3),
    litC: mix(4),
    litH: from[5] + litTurn * t,
  }
}

const LIGHT = lchToHex([0.955, 0.006, 90])

/** Every tone a page needs, from one hue. */
export function filmPalette(hue: FilmHue): FilmPalette {
  if (hue === null) {
    // Black and white: charcoal and silver. The one lit page whose main
    // button is ink, because light on silver would not read as a button.
    const ink = lchToHex([0.19, 0.006, 90])
    return {
      dim: lchToHex([0.31, 0.007, 90]),
      deep: lchToHex([0.25, 0.006, 90]),
      raise: lchToHex([0.39, 0.008, 90]),
      lit: lchToHex([0.86, 0.007, 90]),
      step: lchToHex([0.77, 0.008, 90]),
      ink,
      light: LIGHT,
      mutedDim: lchToHex([0.84, 0.006, 90]),
      mutedLit: lchToHex([0.36, 0.008, 90]),
      lineDim: lchToHex([0.46, 0.008, 90]),
      lineLit: lchToHex([0.68, 0.008, 90]),
      alertDim: lchToHex([0.86, 0.1, 40]),
      alertLit: lchToHex([0.4, 0.15, 28]),
      litAccent: ink,
      litOnAccent: LIGHT,
    }
  }
  const p = pairAt(hue)
  const ink = lchToHex([0.2, 0.045, p.h])
  return {
    dim: lchToHex([p.dimL, p.dimC, p.h]),
    deep: lchToHex([p.dimL - 0.065, p.dimC * 0.86, p.h]),
    raise: lchToHex([p.dimL + 0.07, p.dimC * 1.16, p.h]),
    lit: lchToHex([p.litL, p.litC, p.litH]),
    step: lchToHex([p.litL - 0.07, p.litC * 0.94, p.litH]),
    ink,
    light: LIGHT,
    mutedDim: lchToHex([0.86, 0.03, p.h]),
    mutedLit: lchToHex([0.29, 0.055, p.h]),
    lineDim: lchToHex([p.dimL + 0.12, p.dimC * 0.9, p.h]),
    lineLit: lchToHex([p.litL - 0.17, p.litC * 0.8, p.litH]),
    alertDim: lchToHex([0.88, 0.09, 50]),
    alertLit: lchToHex([0.29, 0.115, 25]),
    litAccent: LIGHT,
    litOnAccent: ink,
  }
}

const BINS = 24

interface Pull {
  /** How hard this hue pulls, and the vector it pulls along. */
  w: number
  x: number
  y: number
}
const still = (): Pull => ({ w: 0, x: 0, y: 0 })
const add = (a: Pull, b: Pull): Pull => ({ w: a.w + b.w, x: a.x + b.x, y: a.y + b.y })
const hueOf = (p: Pull) => Math.round(((Math.atan2(p.y, p.x) * 180) / Math.PI + 360) % 360) % 360

/** Orange to amber: the half of the wheel every poster has some of. */
const isWarm = (h: number) => h > 24 && h < 82

/**
 * The hue a poster is remembered by, from its raw pixels (RGBA bytes).
 *
 * The most common colour on a poster is somebody's face, and the second is the
 * orange half of teal-and-orange grading, so left alone nearly every film comes
 * out brown. Skin is discounted hard, warm tones a little, strong colour counts
 * for more than a lot of weak colour, and a warm winner gives way to a cool
 * runner-up that is nearly as strong.
 *
 * A poster with no strong colour still has a cast (a blue-grey night, a sepia
 * one), and that is the colour people remember it by. Null is only for the ones
 * with neither: black and white.
 */
export function hueOfPixels(data: ArrayLike<number>): FilmHue {
  const bins = Array.from({ length: BINS }, still)
  let cast = still()
  let pixels = 0
  for (let i = 0; i + 3 < data.length; i += 4) {
    pixels += 1
    const [L, C, h] = rgbToLch(data[i], data[i + 1], data[i + 2])
    if (L < 0.08 || L > 0.97) continue
    const x = Math.cos((h * Math.PI) / 180)
    const y = Math.sin((h * Math.PI) / 180)
    const skin = h > 28 && h < 88 && C < 0.125 && L > 0.35
    const faint = C * (skin ? 0.25 : 1)
    cast = add(cast, { w: faint, x: faint * x, y: faint * y })
    if (L < 0.13 || L > 0.96 || C < 0.022) continue
    const w = (skin ? 0.12 : 1) * (isWarm(h) ? 0.55 : 1) * C * C * Math.min(1, (L - 0.06) * 2.4)
    const at = Math.floor(h / (360 / BINS)) % BINS
    bins[at] = add(bins[at], { w, x: w * x, y: w * y })
  }
  if (pixels === 0) return null
  // Neighbouring bins vote together, so a hue on a boundary is not split.
  const votes = bins.map((bin, i) => add(add(bins[(i + BINS - 1) % BINS], bin), bins[(i + 1) % BINS]))
  const strongest = (of: Pull[]) => of.reduce((a, b) => (b.w > a.w ? b : a), still())
  let best = strongest(votes)
  if (isWarm(hueOf(best))) {
    const cool = strongest(votes.filter((v) => v.w > 0 && hueOf(v) >= 100 && hueOf(v) <= 345))
    if (cool.w > best.w * 0.45) best = cool
  }
  if (best.w / pixels >= 0.00016) return hueOf(best)
  const pull = Math.hypot(cast.x, cast.y)
  return pull / pixels >= 0.006 && pull / cast.w > 0.45 ? hueOf(cast) : null
}
