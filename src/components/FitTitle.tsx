import { useLayoutEffect, useRef, useState } from 'react'
import { breakTitle } from '../lib/fitTitle'
import type { FittedTitle } from '../lib/fitTitle'

/**
 * A film's name, as big as the width allows: one short word fills the page,
 * eight words stack into lines that do. Measured in the real font, because the
 * width axis makes any guess from character counts wrong.
 */
export function FitTitle({
  children: text,
  as: Tag = 'h1',
  maxSize = 148,
  maxHeight = 200,
  className = '',
}: {
  children: string
  as?: 'h1' | 'h2' | 'p'
  maxSize?: number
  /** The lines together never stand taller than this. */
  maxHeight?: number
  className?: string
}) {
  const box = useRef<HTMLHeadingElement & HTMLParagraphElement>(null)
  const ruler = useRef<HTMLSpanElement>(null)
  const [fit, setFit] = useState<FittedTitle | null>(null)

  useLayoutEffect(() => {
    const el = box.current
    const probe = ruler.current
    if (!el || !probe) return
    let live = true
    const measure = () => {
      if (!live || el.clientWidth === 0) return
      const words = text.split(/\s+/).filter(Boolean)
      const width = (t: string) => {
        probe.textContent = t
        return probe.getBoundingClientRect().width
      }
      const widths = words.map(width)
      const space = width('a a') - width('aa')
      probe.textContent = ''
      setFit(breakTitle({ words, widths, space, width: el.clientWidth, maxSize, maxHeight }))
    }
    measure()
    // the first paint can land before the webfont does
    void document.fonts?.ready.then(measure)
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => {
      live = false
      watch.disconnect()
    }
  }, [text, maxSize, maxHeight])

  return (
    <Tag
      ref={box}
      className={`t-film relative ${className}`}
      style={{
        fontSize: fit?.size ?? 64,
        // wrapped lines are whatever script the name is in, so they need air
        lineHeight: fit?.wraps ? 1.1 : fit && fit.lines.length > 1 ? 0.86 : 0.8,
        visibility: fit ? undefined : 'hidden',
      }}
    >
      {(fit?.lines ?? [text]).map((line, i) => (
        // the trailing space keeps the words apart for a screen reader
        <span key={i} className={`block ${fit?.wraps ? '[overflow-wrap:anywhere]' : fit ? 'whitespace-nowrap' : ''}`}>
          {line}{' '}
        </span>
      ))}
      <span ref={ruler} aria-hidden className="invisible absolute left-0 top-0 whitespace-nowrap"
        // set again here: inherited, it would be the title's pixels, not this ruler's
        style={{ fontSize: 100, letterSpacing: '-.03em' }}
      />
    </Tag>
  )
}
