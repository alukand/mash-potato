// The Reveal, drawn as an image you can post.
//
// PRIVACY, and it is the reason this file draws instead of screenshotting:
// a shared card carries the GROUP's number and nothing personal — no member
// names, no per-member scores. DESIGN.md's privacy model says ratings are
// never auto-public and that sharing scores happens through a group/community
// number rather than a profile; your own Mashed is yours to post, your
// friend's 3/10 is not yours to publish. Screenshotting the reveal DOM would
// have put four people's cards on the internet, so the card is composed from
// an explicit input type — anything absent from `RevealCardInput` physically
// cannot leak into the image.

import { filmPalette } from './filmColour'
import { filmHueOf } from './ground'
import { sentences } from './nightWords'
import { formatScore } from './scoring'
import mark from '../assets/brand/mascot.webp'
import popcornSticker from '../assets/stickers/popcorn.webp'
import shoutingSticker from '../assets/stickers/shouting.webp'
import skepticalSticker from '../assets/stickers/skeptical.webp'

export interface RevealCardInput {
  groupName: string
  titleName: string
  titleYear: number | null
  mediaType: 'movie' | 'tv'
  /** TMDB poster path: the card's colour, and its picture when there is no still. */
  posterPath: string | null
  /** The film's still. Null or absent: the upper half of the poster stands in. */
  backdropPath?: string | null
  mashed: number | null
  /** Widest gap between two members, the one aggregate worth bragging about. */
  spread: number | null
  /** How many people scored it. A count, never who. */
  raters: number
  /** The clash line, e.g. "United on Story. Split over Pacing." */
  headline: string | null
}

// 4:5 portrait: X shows it uncropped in the timeline, and it fills a phone
// feed (and an Instagram post) better than 16:9.
const W = 1080
const H = 1350
const PAD = 60

/** Mona Sans at one of its three widths. The shorthand, because a canvas only
 *  takes width as a keyword and WebKit has no `fontStretch` on the context. */
const face = (weight: number, width: 'condensed' | 'semi-condensed', px: number) =>
  `${weight} ${width} ${px}px "Mona Sans", system-ui, sans-serif`

/**
 * The card's mascot reacts to the night (DESIGN.md: the share card is the one
 * place a sticker sits beside a score): shouting when the group split,
 * skeptical when the Mashed is low, popcorn for everything else.
 */
export type CardSticker = 'shouting' | 'skeptical' | 'popcorn'

export function cardSticker(mashed: number | null, spread: number | null): CardSticker {
  if (spread !== null && spread >= 3) return 'shouting'
  if (mashed !== null && mashed < 5) return 'skeptical'
  return 'popcorn'
}

const STICKER_SRC: Record<CardSticker, string> = {
  popcorn: popcornSticker,
  shouting: shoutingSticker,
  skeptical: skepticalSticker,
}

/** Whose night it was, as a sentence. A count, never who. */
export function nightLine(groupName: string, raters: number): string {
  return raters > 1 ? `${groupName} scored it blind, ${raters} of them.` : `${groupName} scored it blind.`
}

/** Load a film's picture for canvas use; null on any failure, never throws. */
function loadPicture(path: string, size: 'w500' | 'w1280'): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    // image.tmdb.org allows any origin, so this keeps the canvas untainted and
    // toBlob() legal. Without it every export would throw a SecurityError at
    // the very last step.
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    // Its own address: TMDB only says so to a request that asks, and the page
    // has already cached this same picture from one that did not.
    img.src = `https://image.tmdb.org/t/p/${size}${path}?canvas`
  })
}

/**
 * An image that ships with the app (the logo, a sticker). Same-origin, so it
 * keeps the canvas untainted. Null on failure: the card still works.
 */
function loadAsset(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

/** Greedy wrap that also caps the line count, so a long title cannot run off. */
function wrap(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width <= maxWidth || !line) {
      line = next
    } else {
      lines.push(line)
      line = word
      if (lines.length === maxLines) break
    }
  }
  if (lines.length < maxLines && line) lines.push(line)
  if (lines.length === maxLines) {
    // ellipsise the last line rather than silently dropping the rest
    let last = lines[maxLines - 1]
    if (words.join(' ') !== lines.join(' ')) {
      while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
        last = last.slice(0, -1)
      }
      lines[maxLines - 1] = `${last}…`
    }
  }
  return lines
}

/** The largest size, up to `max`, at which every line fits the width. */
function fitSize(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  font: (px: number) => string,
  maxWidth: number,
  max: number,
): number {
  let px = max
  const wide = () => lines.some((line) => ctx.measureText(line).width > maxWidth)
  ctx.font = font(px)
  while (px > 40 && wide()) {
    px -= 4
    ctx.font = font(px)
  }
  return px
}

/** Letter spacing in em; a no-op where the canvas has none (older WebKit). */
function track(ctx: CanvasRenderingContext2D, px: number, em: number) {
  ctx.letterSpacing = `${(px * em).toFixed(1)}px`
}

/**
 * Draw the card: the lit page, the size of a post. The photograph, the Mashed
 * as large as it goes, what it came down to, in the film's own colour.
 *
 * Fonts come from the Google Fonts CDN, so loading them first matters: without
 * it the first draw silently falls back to a system face and the card ships in
 * the wrong typeface. Offline it degrades to that fallback rather than
 * failing, which is the right trade for a share button.
 */
export async function renderRevealCard(input: RevealCardInput): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not draw the card')

  const [hue, still, logo, sticker] = await Promise.all([
    filmHueOf(input.posterPath),
    input.backdropPath
      ? loadPicture(input.backdropPath, 'w1280')
      : input.posterPath
        ? loadPicture(input.posterPath, 'w500')
        : Promise.resolve(null),
    loadAsset(mark),
    loadAsset(STICKER_SRC[cardSticker(input.mashed, input.spread)]),
    Promise.all([face(900, 'condensed', 100), face(650, 'semi-condensed', 40)].map((f) => document.fonts.load(f))).catch(
      () => undefined,
    ),
  ])
  const { lit, step, ink } = filmPalette(hue)
  const lines = input.headline ? sentences(input.headline) : []

  ctx.fillStyle = lit
  ctx.fillRect(0, 0, W, H)
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'

  // ---- the photograph, edge to edge ----
  const photo = lines.length > 1 ? 416 : 520
  if (still) {
    const scale = Math.max(W / still.naturalWidth, photo / still.naturalHeight)
    const w = still.naturalWidth * scale
    const h = still.naturalHeight * scale
    // faces sit in the upper part of a still, and higher still on a poster
    const top = (h - photo) * (input.backdropPath ? 0.3 : 0.05)
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, W, photo)
    ctx.clip()
    ctx.drawImage(still, (W - w) / 2, -top, w, h)
    ctx.restore()
  } else {
    // no picture anywhere: the name is the picture
    ctx.fillStyle = step
    ctx.fillRect(0, 0, W, photo)
    ctx.fillStyle = ink
    const poster = (size: number) => face(900, 'condensed', size)
    let size = 196
    let name: string[] = []
    do {
      size -= 8
      ctx.font = poster(size)
      track(ctx, size, -0.03)
      name = wrap(ctx, input.titleName, W - PAD * 2, 4)
    } while (size > 72 && (name.length * size * 0.88 > photo - 110 || name.some((l) => ctx.measureText(l).width > W - PAD * 2)))
    name.forEach((line, i) => ctx.fillText(line, PAD, photo - 44 - (name.length - 1 - i) * size * 0.88))
  }

  // ---- the Mashed, as large as it goes ----
  ctx.fillStyle = ink
  const number = input.mashed === null ? 'None' : formatScore(input.mashed)
  let px = 584
  const numberFont = (size: number) => face(900, 'condensed', size)
  do {
    px -= 4
    ctx.font = numberFont(px)
    track(ctx, px, -0.045)
  } while (px > 200 && ctx.measureText(number).width > 640)
  const cap = ctx.measureText('7').actualBoundingBoxAscent
  const base = photo + 58 + cap
  // the first digit's own left edge on the margin, not its side bearing
  ctx.fillText(number, PAD - 8 + ctx.measureText(number).actualBoundingBoxLeft, base)
  const after = PAD + ctx.measureText(number).width + 24
  ctx.font = face(850, 'condensed', 60)
  track(ctx, 60, -0.01)
  ctx.fillText('Mashed', after, base)

  // ---- the mascot, reacting to the number from beside it ----
  if (sticker) {
    const room = W - after - 24
    const sh = Math.min(cap - 60, (room * sticker.naturalHeight) / sticker.naturalWidth)
    const sw = (sh * sticker.naturalWidth) / sticker.naturalHeight
    ctx.drawImage(sticker, after + (room - sw) / 2, base - 76 - sh, sw, sh)
  }

  // ---- what it was, and what it came down to ----
  let y = base + 74
  const about = (size: number) => face(700, 'semi-condensed', size)
  ctx.font = about(44)
  track(ctx, 44, -0.005)
  const title = still
    ? `${input.titleName}${input.titleYear ? `, ${input.titleYear}` : ''}`
    : `${input.mediaType === 'movie' ? 'Film' : 'Show'}${input.titleYear ? `, ${input.titleYear}` : ''}`
  for (const line of wrap(ctx, title, W - PAD * 2, lines.length > 1 ? 1 : 2)) {
    ctx.fillText(line, PAD, y)
    y += 50
  }
  if (lines.length > 0) {
    const headline = (size: number) => face(900, 'condensed', size)
    track(ctx, 104, -0.022)
    const size = fitSize(ctx, lines, headline, W - PAD * 2, 104)
    track(ctx, size, -0.022)
    y += size * 0.62
    for (const line of lines) {
      ctx.fillText(line, PAD, y)
      y += size * 0.95
    }
  }

  // ---- the foot: whose night, and where this came from ----
  const foot = H - 52
  let x = PAD
  if (logo) {
    const lh = 72
    const lw = (lh * logo.naturalWidth) / logo.naturalHeight
    ctx.drawImage(logo, PAD, foot - lh + 18, lw, lh)
    x = PAD + lw + 16
  }
  ctx.font = face(850, 'condensed', 38)
  track(ctx, 38, -0.005)
  ctx.fillText('mashpotato.app', x, foot)
  const left = x + ctx.measureText('mashpotato.app').width + 40
  ctx.textAlign = 'right'
  ctx.font = face(600, 'semi-condensed', 30)
  track(ctx, 30, 0)
  // a long group name keeps its name and loses the count
  const whose = [nightLine(input.groupName, input.raters), nightLine(input.groupName, 1), input.groupName]
  const room = W - PAD - left
  ctx.fillText(whose.find((t) => ctx.measureText(t).width <= room) ?? wrap(ctx, input.groupName, room, 1)[0] ?? '', W - PAD, foot)

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not draw the card'))),
      'image/png',
    )
  })
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      const result = String(reader.result)
      // strip the "data:image/png;base64," prefix Filesystem does not want
      resolve(result.slice(result.indexOf(',') + 1))
    }
    reader.onerror = () => reject(new Error('Could not read the card'))
    reader.readAsDataURL(blob)
  })
}

export type ShareOutcome = 'shared' | 'downloaded' | 'unsupported'

/**
 * Hand the card to the OS.
 *
 * Native goes through Capacitor (write to cache, share the file URI) because
 * `navigator.share` with files is unreliable in WKWebView. The web path tries
 * the Web Share API and falls back to a download, so the button still does
 * something honest in a desktop browser.
 */
export async function shareRevealCard(blob: Blob, fileName: string): Promise<ShareOutcome> {
  const { Capacitor } = await import('@capacitor/core')

  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    const { Share } = await import('@capacitor/share')
    const written = await Filesystem.writeFile({
      path: fileName,
      data: await blobToBase64(blob),
      directory: Directory.Cache,
    })
    await Share.share({ files: [written.uri] })
    return 'shared'
  }

  const file = new File([blob], fileName, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] })
    return 'shared'
  }

  downloadRevealCard(blob, fileName)
  return 'downloaded'
}

/** Save the card as a file (the web's "save image"; native saves from the share sheet). */
export function downloadRevealCard(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  // Revoking synchronously can beat the download on some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/**
 * How this device can hand the card on: natively (the iOS/Android share sheet,
 * whose Save Image puts it in Photos), through the Web Share API, or only as a
 * download.
 */
export async function cardShareMode(): Promise<'native' | 'webShare' | 'download'> {
  const { Capacitor } = await import('@capacitor/core')
  if (Capacitor.isNativePlatform()) return 'native'
  const probe = new File([new Blob()], 'card.png', { type: 'image/png' })
  return navigator.canShare?.({ files: [probe] }) ? 'webShare' : 'download'
}
