import { useEffect, useState } from 'react'

/**
 * The strip behind the phone's own clock and battery. The status bar's words
 * are light, so once a page has scrolled (or the lights are up) they need the
 * dim behind them. It is as tall as the notch, which on the web is nothing.
 */
export function StatusStrip() {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const read = () => setScrolled(window.scrollY > 24)
    read()
    window.addEventListener('scroll', read, { passive: true })
    return () => window.removeEventListener('scroll', read)
  }, [])
  return <div aria-hidden className="mp-status" data-scrolled={scrolled || undefined} />
}
