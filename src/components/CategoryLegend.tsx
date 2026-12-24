import { useState } from 'react'
import { catalogCategory, catalogCategoryByLabel } from '../lib/rubricCatalog'
import { Action, Chevron } from './ui'

interface CategoryLegendProps {
  /** Ordered categories to define (a session's rubric or the group's). */
  entries: { key: string; label: string }[]
  /** One line above the list: which rubric this is. */
  note?: string
  className?: string
}

// A quiet key to the rubric: what each category means, one line apiece.
// Collapsed by default so the scoring moment stays uncluttered; definitions
// come from the catalog, and a group's custom category says so.
export function CategoryLegend({ entries, note, className = '' }: CategoryLegendProps) {
  const [open, setOpen] = useState(false)
  if (entries.length === 0) return null
  return (
    <div className={className}>
      <Action expanded={open} icon={<Chevron open={open} />} onClick={() => setOpen((v) => !v)}>
        What the categories mean
      </Action>
      {open && (
        <div className="mp-view-enter pb-4">
          {note && <p className="t-body mb-4">{note}</p>}
          <dl className="flex flex-col gap-3.5">
            {entries.map((e) => (
              <div key={e.key}>
                {/* the entry's own label wins: it carries per-round renames
                    (Voice Acting on animated nights) and the group's renames */}
                <dt className="t-row">{e.label}</dt>
                <dd className="t-body text-muted">
                  {catalogCategoryByLabel(e.label)?.blurb ??
                    catalogCategory(e.key)?.blurb ??
                    'A category this group added.'}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  )
}
