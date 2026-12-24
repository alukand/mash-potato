import { useState } from 'react'
import type { GroupLogEntry } from '../lib/api'
import { formatScore } from '../lib/scoring'
import { NightRow } from './NightRow'
import { Action, Chevron, Chip, CloseIcon, IconButton, SectionTitle, fieldClass } from './ui'

/** What fits before the log starts to feel like a database. */
const FIRST = 6

function night(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const sameYear = d.getFullYear() === new Date().getFullYear()
  return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
}

/**
 * Every night the group has revealed, each in its film's light. Search is
 * behind its mark, because most visits are for last week, not for last year.
 */
export function GroupLog({
  entries,
  onOpenSession,
  onOpenHistory,
}: {
  entries: GroupLogEntry[]
  onOpenSession: (sessionId: string) => void
  /** The group's whole run: taste twins, the recap, every night. */
  onOpenHistory: () => void
}) {
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [media, setMedia] = useState<'all' | 'movie' | 'tv'>('all')
  const [all, setAll] = useState(false)

  if (entries.length === 0) return null

  const q = query.trim().toLowerCase()
  const found = entries.filter(
    (e) => (media === 'all' || e.mediaType === media) && (q.length === 0 || e.titleName.toLowerCase().includes(q)),
  )
  const shown = all || q || media !== 'all' ? found : found.slice(0, FIRST)
  const scored = entries.filter((e) => e.mashed !== null)
  const average = scored.length > 0 ? scored.reduce((sum, e) => sum + (e.mashed ?? 0), 0) / scored.length : null
  const mixed = entries.some((e) => e.mediaType === 'movie') && entries.some((e) => e.mediaType === 'tv')

  return (
    <section>
      <SectionTitle
        note={
          scored.length >= 3 && average !== null
            ? `${entries.length} nights, ${formatScore(average)} on average.`
            : undefined
        }
        action={
          entries.length > FIRST && (
            <IconButton
              label={searching ? 'Close the search' : 'Search the log'}
              expanded={searching}
              className="-my-1.5 -mr-2.5"
              onClick={() => {
                setSearching(!searching)
                setQuery('')
                setMedia('all')
              }}
            >
              {searching ? (
                <CloseIcon />
              ) : (
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden>
                  <circle cx="10" cy="10" r="7" />
                  <path d="m15 15 7 7" />
                </svg>
              )}
            </IconButton>
          )
        }
      >
        The log
      </SectionTitle>
      {searching && (
        <div className="mp-rise mb-3">
          <input
            type="text"
            maxLength={100}
            autoFocus
            aria-label="Search the log"
            placeholder="A film or a show"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={fieldClass}
          />
          {mixed && (
            <div className="mt-2 flex gap-2">
              {(['all', 'movie', 'tv'] as const).map((m) => (
                <Chip key={m} on={media === m} onClick={() => setMedia(m)}>
                  {m === 'all' ? 'All' : m === 'movie' ? 'Films' : 'Shows'}
                </Chip>
              ))}
            </div>
          )}
        </div>
      )}
      {found.length === 0 ? (
        <p className="t-body text-muted">Nothing in the log matches.</p>
      ) : (
        <>
          <p aria-hidden className="t-small mb-1.5 text-right font-bold">Mashed</p>
          <ul className="bleed-x flex flex-col gap-0.5">
            {shown.map((e) => (
              <li key={e.sessionId}>
                <NightRow
                  posterPath={e.posterPath}
                  name={e.titleName}
                  note={night(e.revealedAt)}
                  mashed={e.mashed}
                  onOpen={() => onOpenSession(e.sessionId)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="pt-1">
        {shown.length < found.length && (
          <Action icon={<Chevron open={false} />} onClick={() => setAll(true)}>
            All {found.length} nights
          </Action>
        )}
        {/* the same three-night floor the history page uses before it makes a claim */}
        {scored.length >= 3 && <Action onClick={onOpenHistory}>The story so far</Action>}
      </div>
    </section>
  )
}
