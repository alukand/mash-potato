import { useId, useRef, useState } from 'react'
import { saveMyGenreRubric } from '../lib/api'
import type { GroupRubricRow } from '../lib/api'
import { genreDef, standardRowsFor } from '../lib/genres'
import type { GenreKey } from '../lib/genres'
import { RubricRowsEditor } from './RubricRowsEditor'
import { Sheet } from './Sheet'
import { CtaButton } from './ui'

// Your own rubric for one genre, in the one rubric editor. It starts from
// the genre's standard (your mode's card plus what the genre adds), is used
// for your ratings of that genre alone and in every group, and can go back
// to the standard at any time.
export function GenreRubricSheet({
  userId,
  genre,
  initial,
  note,
  onSaved,
  onClose,
}: {
  userId: string
  genre: GenreKey
  /** Your own rows for the genre, or null to start from the standard. */
  initial: GroupRubricRow[] | null
  /** A line under the title, e.g. when a round under way is unaffected. */
  note?: string
  /** Saved: your rows, or null when you chose the standard. */
  onSaved: (rows: GroupRubricRow[] | null) => void
  onClose: () => void
}) {
  const g = genreDef(genre)
  const [rows, setRows] = useState<GroupRubricRow[]>(() => initial ?? standardRowsFor('buff', genre))
  // What the sheet opened with. Saving it unchanged would only freeze the
  // standard into a personal copy.
  const [original] = useState(() => JSON.stringify(rows))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Asking replaces the button row, so focus is handed over by hand: to
  // "Keep mine" when the question opens, back to the asking button after.
  const [standard, setStandard] = useState<'idle' | 'asking' | 'kept'>('idle')
  const [confirmClose, setConfirmClose] = useState(false)
  const ids = useId()
  const keepEditing = useRef<HTMLButtonElement>(null)
  // Set by Discard, so the close it asks for is let through.
  const discarding = useRef(false)
  const dirty = JSON.stringify(rows) !== original
  // An all-zero rubric would score every title in this genre 0 for you,
  // alone and in every group, so it cannot be saved.
  const valid = rows.some((r) => r.enabled && r.weight > 0)

  async function save(next: GroupRubricRow[] | null) {
    setBusy(true)
    setError(null)
    try {
      await saveMyGenreRubric(userId, genre, next)
      onSaved(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your rubric.')
      setBusy(false)
    }
  }

  // Closing (X, backdrop, Escape) with unsaved edits asks first.
  function beforeClose() {
    if (!dirty || discarding.current) return true
    setConfirmClose(true)
    // Already asked: bring the question back into view.
    keepEditing.current?.focus()
    return false
  }

  return (
    <Sheet label={`Your ${g.label} rubric`} onClose={onClose} beforeClose={beforeClose}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-[20px] font-semibold leading-tight">Your {g.label} rubric</h2>
          <p className="mt-1 text-[13px] leading-snug text-muted">
            Used for every {g.label} title you rate, alone and in all your groups.
            {g.change ? ` The standard ${g.change}.` : ' The standard is your usual rubric.'}
          </p>
          {note && <p className="mt-1.5 text-[12px] leading-snug text-gold">{note}</p>}
        </div>
        <button
          type="button"
          data-sheet-close
          aria-label="Close"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line text-muted transition-colors hover:text-text active:bg-surface-2"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>

      {confirmClose && (
        <div role="group" aria-labelledby={`${ids}-close`} className="mp-rise mt-3 text-[13px]">
          <p id={`${ids}-close`}>Discard your changes?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              ref={keepEditing}
              type="button"
              autoFocus
              onClick={() => setConfirmClose(false)}
              className="min-h-11 px-3 text-teal"
            >
              Keep editing
            </button>
            <button
              type="button"
              data-sheet-close
              disabled={busy}
              onClick={() => {
                discarding.current = true
              }}
              className="min-h-11 px-3 text-coral"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      <div className="mt-4">
        <RubricRowsEditor rows={rows} onChange={setRows} disabled={busy} />
      </div>

      {error && (
        <p role="alert" className="mt-3 text-[13px] leading-snug text-coral">
          {error}
        </p>
      )}
      {standard === 'asking' ? (
        <div role="group" aria-labelledby={`${ids}-standard`} className="mp-rise mt-4 text-[13px]">
          <p id={`${ids}-standard`}>Go back to the standard? Your {g.label} weights are removed.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              autoFocus
              disabled={busy}
              onClick={() => setStandard('kept')}
              className="min-h-11 px-3 text-muted"
            >
              Keep mine
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void save(null)}
              className="min-h-11 px-3 text-coral"
            >
              {busy ? 'Saving…' : 'Use the standard'}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {/* Only a rubric of your own can go back to the standard. */}
          {initial !== null && (
            <button
              type="button"
              autoFocus={standard === 'kept'}
              disabled={busy}
              onClick={() => setStandard('asking')}
              className="min-h-11 flex-1 rounded-full border border-line px-4 text-[13px] font-semibold text-muted transition-colors hover:text-text active:bg-surface-2 disabled:opacity-60"
            >
              Use the standard
            </button>
          )}
          <CtaButton
            onClick={() => void save(rows)}
            disabled={busy || !valid || !dirty}
            className="min-h-11 flex-1 px-4 text-[13px]"
          >
            {busy ? 'Saving…' : `Save my ${g.label} rubric`}
          </CtaButton>
        </div>
      )}
    </Sheet>
  )
}
