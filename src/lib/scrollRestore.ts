// Coming Back to a page that was unmounted: it has to load and grow before
// the old offset exists, so the restore holds the position for a moment and
// lets go the instant you touch the screen. Shared by the signed-in view
// stack (App.tsx) and the signed-out shell.

/**
 * Put the window back at `y` and keep it there while the page settles.
 * Returns a stop function (safe to call more than once, and after it has
 * finished by itself).
 */
export function holdScroll(y: number): () => void {
  if (y <= 0) {
    window.scrollTo(0, 0)
    return () => {}
  }
  const started = performance.now()
  let frame = 0
  let steadySince = 0
  let lastHeight = 0
  let done = false
  const stop = () => {
    if (done) return
    done = true
    cancelAnimationFrame(frame)
    window.removeEventListener('touchstart', stop)
    window.removeEventListener('pointerdown', stop)
    window.removeEventListener('wheel', stop)
    window.removeEventListener('keydown', stop)
  }
  const step = () => {
    const now = performance.now()
    const height = document.documentElement.scrollHeight
    if (height - window.innerHeight >= y) {
      if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y)
      if (height !== lastHeight || steadySince === 0) steadySince = now
    }
    lastHeight = height
    // Done once it has sat there on a steady page for a beat, or the page
    // never grew that tall.
    if ((steadySince > 0 && now - steadySince > 500) || now - started > 2500) {
      stop()
      return
    }
    frame = requestAnimationFrame(step)
  }
  window.addEventListener('touchstart', stop, { passive: true })
  window.addEventListener('pointerdown', stop, { passive: true })
  window.addEventListener('wheel', stop, { passive: true })
  window.addEventListener('keydown', stop)
  frame = requestAnimationFrame(step)
  return stop
}
