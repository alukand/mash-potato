/**
 * For a list where one line opens in place and another closes. When the one
 * that closed was higher up, everything under it jumped, the line you tapped
 * included: this puts it back under the finger. Then, if what it opened would
 * be behind the tab bar, it comes up by what is hidden, though never so far
 * that the line itself is lost. Call it in a layout effect, before the frame
 * is drawn, on a list with `overflow-anchor: none`.
 */
export function holdInPlace(line: HTMLElement, top: number, opened: boolean) {
  const moved = line.getBoundingClientRect().top - top
  if (Math.abs(moved) > 0.5) window.scrollBy({ top: moved, behavior: 'instant' })
  if (!opened) return
  const bar = document.querySelector('.mp-tabs')?.getBoundingClientRect().height ?? 0
  const box = line.getBoundingClientRect()
  const by = Math.min(box.bottom - (window.innerHeight - bar), box.top - window.innerHeight / 4)
  if (by <= 0) return
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  window.scrollBy({ top: by, behavior: still ? 'instant' : 'smooth' })
}
