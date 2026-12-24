import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// As much of a browser's history as this needs: entries, and a Back that lands
// after the code that asked for it has finished.
function browser() {
  const entries: unknown[] = ['the list', 'the film']
  let at = 1
  /** What App does on a pop: false means the page underneath moved. */
  let onPop = () => {}
  const history = {
    scrollRestoration: 'auto' as ScrollRestoration,
    get state() {
      return entries[at]
    },
    pushState(state: unknown) {
      entries.splice(at + 1)
      entries.push(state)
      at += 1
    },
    back() {
      setTimeout(() => {
        at -= 1
        onPop()
      })
    },
  }
  return { history, entries, here: () => entries[at], listen: (f: () => void) => (onPop = f) }
}

let web: ReturnType<typeof browser>
let own: typeof import('./ownBack')
/** Pops that moved the page underneath. */
let moved: number

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  web = browser()
  vi.stubGlobal('window', { history: web.history })
  own = await import('./ownBack')
  moved = 0
  web.listen(() => {
    if (!own.backWasTaken()) moved += 1
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const goBack = () => {
  web.history.back()
  vi.runAllTimers()
}

describe('holdBack', () => {
  it('takes a Back for itself and leaves the page where it was', () => {
    let letGo = () => {}
    const close = vi.fn(() => letGo())
    letGo = own.holdBack(close)
    goBack()
    expect(close).toHaveBeenCalledTimes(1)
    expect(moved).toBe(0)
    expect(web.here()).toBe('the film')
    // and the next one is the page's again
    goBack()
    expect(moved).toBe(1)
    expect(web.here()).toBe('the list')
  })

  it('goes on taking them while it stays open to ask something', () => {
    const ask = vi.fn()
    own.holdBack(ask)
    goBack()
    goBack()
    expect(ask).toHaveBeenCalledTimes(2)
    expect(moved).toBe(0)
  })

  it('closed by its own button, it leaves no entry behind', () => {
    own.holdBack(() => {})()
    vi.runAllTimers()
    expect(web.here()).toBe('the film')
    expect(moved).toBe(0)
    expect(web.history.scrollRestoration).toBe('auto')
  })

  it('opened, closed and opened at once (React in development) it holds one entry', () => {
    own.holdBack(() => {})()
    const letGo = own.holdBack(() => {})
    vi.runAllTimers()
    expect(web.entries).toHaveLength(3)
    letGo()
    vi.runAllTimers()
    expect(web.here()).toBe('the film')
    expect(moved).toBe(0)
  })
})
