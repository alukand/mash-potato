import { useEffect } from 'react'
import type { RefObject } from 'react'

/** Where something stands: each element around it, and which child it is of that. */
type Spot = { parent: Element; at: number }

function spotsAbove(el: Element): Spot[] {
  const spots: Spot[] = []
  for (let here = el; here.parentElement && here.parentElement !== document.body; here = here.parentElement) {
    spots.push({ parent: here.parentElement, at: [...here.parentElement.children].indexOf(here) })
    if (here.parentElement.matches('main, dialog')) break
  }
  return spots
}

/**
 * The question has gone, and the focus with it: on to the nearest button to
 * where it stood, which is most often the one that raised it. Never a field,
 * which would bring the keyboard up.
 */
function focusWhatIsThereNow(spots: Spot[]) {
  if (document.activeElement !== document.body) return
  for (const { parent, at } of spots) {
    if (!parent.isConnected) continue
    for (const near of [parent.children[at], parent]) {
      if (!near) continue
      for (const el of [near, ...near.querySelectorAll('button, a[href]')]) {
        if (!(el instanceof HTMLElement) || !el.matches('button, a[href]')) continue
        el.focus({ preventScroll: true })
        // hidden and disabled ones do not take it
        if (document.activeElement === el) return
      }
    }
  }
}

/**
 * For something that goes away once it is answered. If the focus goes with it,
 * a keyboard or a screen reader would be left nowhere: hand it on instead.
 */
export function useKeepPlace(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const box = ref.current
    if (!box) return
    const spots = spotsAbove(box)
    return () => focusWhatIsThereNow(spots)
  }, [ref])
}
