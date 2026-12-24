import { useLayoutEffect, useRef, useState } from 'react'
import { holdInPlace } from '../lib/holdInPlace'
import type { LineState } from '../components/SettingLine'

/**
 * A list of settings with one open at a time, the tapped line held under your
 * thumb. Its place is read off its section, because an open line sticks and
 * would report the screen's edge. Give the list `overflowAnchor: 'none'`, or
 * the browser's own correction is added to this one.
 */
export function useSettingLines<Key extends string>(startAt: Key | null = null) {
  const [openKey, setOpenKey] = useState<Key | null>(startAt)
  const tapped = useRef<{ line: HTMLElement; top: number; opening: boolean } | null>(null)
  // A layout effect, so it is done before a question inside brings itself into
  // view (Ask does that in an effect).
  useLayoutEffect(() => {
    if (tapped.current === null) return
    const { line, top, opening } = tapped.current
    tapped.current = null
    holdInPlace(line, top, opening)
  }, [openKey])

  const line = (key: Key): LineState => ({
    open: openKey === key,
    onToggle: (row) => {
      const opening = openKey !== key
      tapped.current = { line: row.closest('section') ?? row, top: row.getBoundingClientRect().top, opening }
      setOpenKey(opening ? key : null)
    },
  })
  return { line, openKey, setOpenKey }
}
