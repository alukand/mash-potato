import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { useBandDrag } from './useBandDrag'

// A band 100 wide, so a pointer at 40 is 0.4 of the way along.
const band = { getBoundingClientRect: () => ({ left: 0, width: 100 }), setPointerCapture: () => {} }
let heard: string[]
let drag: ReturnType<typeof useBandDrag<number | undefined>>

function show(value: number | undefined, disabled = false) {
  heard = []
  renderToString(
    createElement(function Band() {
      drag = useBandDrag<number | undefined>({
        value,
        disabled,
        onAt: (f) => heard.push(`at ${f}`),
        onBack: (was) => heard.push(`back to ${was}`),
      })
      return null
    }),
  )
}
const e = (x: number, y = 0, more = {}) =>
  ({ clientX: x, clientY: y, button: 0, pointerId: 1, pointerType: 'touch', currentTarget: band, target: band, ...more }) as never

beforeEach(() => show(undefined))

describe('a thumb on its way past', () => {
  it('leaves nothing behind when it drifts sideways before the page moves', () => {
    drag.onPointerDown(e(40, 300))
    drag.onPointerMove(e(47, 290))
    drag.onPointerCancel(e(47, 290))
    expect(heard).toEqual([])
  })
  it('leaves nothing behind when it comes down to stop the page', () => {
    // no click follows: that is how the browser says it was not a tap
    drag.onPointerDown(e(40, 300))
    drag.onPointerUp(e(40, 300))
    expect(heard).toEqual([])
  })
  it('puts the old value back when the page takes a drag over', () => {
    show(7)
    drag.onPointerDown(e(40))
    drag.onPointerMove(e(60, 4))
    drag.onPointerCancel(e(62, 30))
    expect(heard).toEqual(['at 0.6', 'back to 7'])
    show(undefined)
    drag.onPointerDown(e(40))
    drag.onPointerMove(e(60, 4))
    drag.onPointerCancel(e(62, 30))
    expect(heard).toEqual(['at 0.6', 'back to undefined'])
  })
})

describe('meaning it', () => {
  it('takes a tap once', () => {
    drag.onPointerDown(e(40))
    drag.onPointerUp(e(41))
    drag.onClick(e(41))
    expect(heard).toEqual(['at 0.41'])
  })
  it('follows a drag, past either end, and ignores the click a mouse adds', () => {
    drag.onPointerDown(e(40, 0, { pointerType: 'mouse' }))
    drag.onPointerMove(e(50, 6))
    drag.onPointerMove(e(130, 40))
    drag.onPointerUp(e(-20, 40))
    drag.onClick(e(-20, 40))
    expect(heard).toEqual(['at 0.5', 'at 1', 'at 0'])
  })
  it('is one finger at a time', () => {
    drag.onPointerDown(e(40))
    drag.onPointerMove(e(90, 0, { pointerId: 2 }))
    drag.onPointerCancel(e(90, 0, { pointerId: 2 }))
    expect(heard).toEqual([])
    drag.onPointerMove(e(50))
    expect(heard).toEqual(['at 0.5'])
  })
  it('is not a screen reader pressing the input inside', () => {
    drag.onClick(e(50, 0, { target: {} }))
    expect(heard).toEqual([])
  })
  it('does nothing on a locked card', () => {
    show(7, true)
    drag.onPointerDown(e(40))
    drag.onPointerMove(e(80))
    drag.onPointerUp(e(80))
    drag.onClick(e(80))
    expect(heard).toEqual([])
  })
})
