import { useLayoutEffect, useRef, useState } from 'react'

const pen = document.createElement('canvas').getContext('2d')

/** The empty space a digit carries on its left, in em: a 6 has more than a 7. */
function sideBearing(text: string): number {
  if (!pen) return 0
  pen.font = '900 condensed 100px "Mona Sans", system-ui, sans-serif'
  return -pen.measureText(text).actualBoundingBoxLeft / 100
}

/**
 * A Mashed score as large as its line allows, leaving `reserve` px beside it
 * for the word that says what it is. "7.8" and "10.0" are very different
 * widths, so the size is measured, never guessed.
 */
export function BigNumber({ children: text, max = 276, reserve = 104 }: { children: string; max?: number; reserve?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [size, setSize] = useState<number | null>(null)
  const [bearing, setBearing] = useState(0.035)
  useLayoutEffect(() => {
    const el = ref.current
    const line = el?.parentElement
    if (!el || !line) return
    let live = true
    const measure = () => {
      if (!live) return
      const room = line.clientWidth - parseFloat(getComputedStyle(line).paddingLeft) - parseFloat(getComputedStyle(line).paddingRight)
      const now = parseFloat(getComputedStyle(el).fontSize)
      const at100 = (el.getBoundingClientRect().width / now) * 100
      setBearing(sideBearing(text))
      if (room > 0 && at100 > 0) setSize(Math.floor(Math.min(max, ((room - reserve) / at100) * 100)))
    }
    measure()
    // the first paint can land before the webfont does
    void document.fonts?.ready.then(measure)
    const watch = new ResizeObserver(measure)
    watch.observe(line)
    return () => {
      live = false
      watch.disconnect()
    }
  }, [text, max, reserve])
  return (
    <span
      ref={ref}
      className="t-mash block shrink-0"
      // the first digit's own side bearing, taken back so its ink stands on the margin
      style={{ fontSize: size ?? max * 0.8, marginLeft: `${-bearing}em`, visibility: size ? undefined : 'hidden' }}
    >
      {text}
    </span>
  )
}
