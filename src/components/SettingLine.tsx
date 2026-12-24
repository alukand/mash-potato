import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { Chevron } from './ui'

/** What every setting is told by the list it stands in: only one is open at a time. */
export interface LineState {
  open: boolean
  onToggle: (row: HTMLElement) => void
}

/**
 * One thing you can set, as a line of words: what it is, how it stands now,
 * and under it, once opened, the way to change it.
 */
export function SettingLine({
  name,
  value,
  danger = false,
  keep = false,
  open,
  onToggle,
  children,
}: LineState & {
  name: string
  /** How it stands now. Left out while that is not known. */
  value?: ReactNode
  /** It ends something. */
  danger?: boolean
  /** Closing only puts it away: what was half typed is there next time. */
  keep?: boolean
  children: ReactNode
}) {
  const id = useId()
  const [seen, setSeen] = useState(open)
  if (open && !seen) setSeen(true)
  return (
    <section>
      {/* Open, it stays at the top of the screen for as long as you are in it,
          so a long one (the rubric) closes from wherever you have got to. */}
      <h2
        className={`bleed-x bg-bg ${open ? 'sticky z-10' : ''}`}
        style={open ? { top: 'env(safe-area-inset-top)' } : undefined}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={(e) => onToggle(e.currentTarget)}
          className="mp-row flex min-h-16 w-full items-center gap-4 px-5 py-2.5 text-left"
        >
          {/* A value with no room beside its name goes under it, whole. */}
          <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4">
            <span className={`t-h3 min-w-0 break-words ${danger ? 'text-alert' : ''}`}>{name}</span>
            {value && <span className="t-body min-w-0 break-words text-muted">{value}</span>}
          </span>
          <Chevron open={open} />
        </button>
      </h2>
      {(open || (keep && seen)) && (
        <div id={id} hidden={!open} className="mp-rise pb-10 pt-1">
          {children}
        </div>
      )}
    </section>
  )
}
