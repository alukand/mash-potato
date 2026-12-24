// A full-screen thing laid over a page at the same address (the solo card) is a
// place to whoever is looking at it, so the browser's Back, and Android's, has
// to go back from IT, and not from the page underneath. While it is open it
// holds a history entry of its own, and App's popstate asks here first.

let onBack: (() => void) | null = null
/** Closed, and about to step off our entry. */
let closing: ReturnType<typeof setTimeout> | undefined
/** The next pop is that step, not a person going back. */
let stepping = false
let restoration: ScrollRestoration = 'auto'

const onOurEntry = () => (window.history.state as { over?: boolean } | null)?.over === true

/** Every Back goes to `handler` until the returned function is called. */
export function holdBack(handler: () => void): () => void {
  onBack = handler
  const reopened = closing !== undefined && onOurEntry()
  clearTimeout(closing)
  closing = undefined
  // Opened again before it had stepped off (React runs an effect twice in
  // development): the entry is still there, so it is used again.
  if (!reopened) {
    // The page underneath puts itself back where it was; the browser would put
    // it where it stood when this entry was made, which is already wrong.
    if (window.history.scrollRestoration !== 'manual') restoration = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'
    window.history.pushState({ over: true }, '')
  }
  return () => {
    onBack = null
    closing = setTimeout(() => {
      closing = undefined
      if (onOurEntry()) {
        stepping = true
        window.history.back()
      }
      // once that step is over
      setTimeout(() => {
        if (!onBack) window.history.scrollRestoration = restoration
      }, 300)
    })
  }
}

/** True when a pop was about the thing on top, and the page has to stay put. */
export function backWasTaken(): boolean {
  if (stepping) {
    stepping = false
    return true
  }
  if (!onBack) return false
  // That Back used our entry up. A fresh one, so that whichever way the thing
  // closes, or if it stays open to ask something, it closes from the same spot.
  window.history.pushState({ over: true }, '')
  onBack()
  return true
}
