import { useLayoutEffect, useRef, useState } from 'react'

/** Lines shown before the word "More". */
const LINES = 5

/**
 * What a film is about: the first lines, and the rest behind a word. A text
 * only a line longer than that is shown whole, because "More" would take up
 * the line it is hiding.
 */
export function LongText({ children: text }: { children: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  const [long, setLong] = useState(false)
  const [open, setOpen] = useState(false)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    // scrollHeight is the whole text's height, cut off or not
    const measure = () => setLong(el.scrollHeight > parseFloat(getComputedStyle(el).lineHeight) * (LINES + 1.5))
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [text])

  return (
    <div>
      <p ref={ref} className={`t-body ${long && !open ? 'line-clamp-5' : ''}`}>
        {text}
      </p>
      {long && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="t-body -mb-2.5 flex min-h-11 items-center pr-4 font-bold underline decoration-2 underline-offset-4"
        >
          {open ? 'Less' : 'More'}
        </button>
      )}
    </div>
  )
}
