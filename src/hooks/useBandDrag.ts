import { useRef } from 'react'
import type { MouseEvent, PointerEvent } from 'react'

/** How far sideways a finger goes before it means the band and not the page. */
const SIDEWAYS_PX = 6

interface BandDrag<T> {
  /** What the band says now, handed back if the gesture turns out to be a scroll. */
  value: T
  /** Where the pointer is along the band, 0 to 1. */
  onAt: (fraction: number) => void
  onBack: (value: T) => void
  disabled?: boolean
}

/**
 * Tap a band, or drag along it.
 *
 * Most touches on a scorecard are a thumb scrolling past it, and none of those
 * may leave a value behind. The band's `touch-action: pan-y` gives up and down
 * to the page, but the browser only takes a gesture over once the thumb has
 * moved a little, so three rules of our own:
 * - a move counts once it is more sideways than up or down;
 * - a tap is the browser's own `click`. It sends none for a finger that came
 *   down to stop a moving page, and a `pointerup` it does;
 * - a gesture the page takes after all puts the old value back.
 */
export function useBandDrag<T>({ value, onAt, onBack, disabled = false }: BandDrag<T>) {
  const press = useRef<{ id: number; x: number; y: number; was: T; dragging: boolean } | null>(null)
  /** The last press was a drag: a mouse ends one of those in a click as well. */
  const dragged = useRef(false)
  const at = (e: MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    onAt(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)))
  }
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      dragged.current = false
      press.current = null
      if (disabled || e.button !== 0) return
      press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, was: value, dragging: false }
      // a mouse leaves the band easily; touch is captured on its own
      if (e.pointerType === 'mouse') e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const p = press.current
      if (!p || p.id !== e.pointerId) return
      if (!p.dragging) {
        const across = Math.abs(e.clientX - p.x)
        if (across < SIDEWAYS_PX || across <= Math.abs(e.clientY - p.y)) return
        p.dragging = true
        dragged.current = true
      }
      at(e)
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const p = press.current
      if (!p || p.id !== e.pointerId) return
      press.current = null
      if (p.dragging) at(e)
    },
    onPointerCancel: (e: PointerEvent<HTMLElement>) => {
      const p = press.current
      if (!p || p.id !== e.pointerId) return
      press.current = null
      if (p.dragging) onBack(p.was)
    },
    onClick: (e: MouseEvent<HTMLElement>) => {
      // a screen reader's press lands on the input inside, which has keys of its own
      if (disabled || dragged.current || e.target !== e.currentTarget) return
      at(e)
    },
  }
}
