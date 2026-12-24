import { useId, useRef, useState } from 'react'
import { saveMyGenreRubric } from '../lib/api'
import type { GroupRubricRow } from '../lib/api'
import { genreDef, standardRowsFor } from '../lib/genres'
import type { GenreKey } from '../lib/genres'
import { RubricRowsEditor } from './RubricRowsEditor'
import { Sheet, SheetHead } from './Sheet'
import { CtaButton, Problem } from './ui'
import { saidWhy } from '../lib/saidWhy'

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
      setError(saidWhy(err, 'Your rubric did not save. Try again.'))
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
      <SheetHead
        note={
          <>
            For every {g.label} title you rate, alone and in all your groups.{' '}
            {g.change ? `The standard ${g.change}.` : 'The standard is your usual rubric.'}
            {note && <span className="mt-1.5 block text-text">{note}</span>}
          </>
        }
      >
        Your {g.label} card
      </SheetHead>

      {confirmClose && (
        <div role="group" aria-labelledby={`${ids}-close`} className="mp-rise mb-7">
          <p id={`${ids}-close`} className="t-h3 mb-3">
            Discard your changes?
          </p>
          <div className="bleed-x flex gap-0.5">
            <button ref={keepEditing} type="button" autoFocus onClick={() => setConfirmClose(false)} data-tone="quiet" className="mp-btn">
              Keep editing
            </button>
            <button
              type="button"
              data-sheet-close
              disabled={busy}
              onClick={() => {
                discarding.current = true
              }}
              data-tone="danger"
              className="mp-btn"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      <RubricRowsEditor rows={rows} onChange={setRows} disabled={busy} />

      {error && <Problem className="bleed-x mt-3">{error}</Problem>}
      {standard === 'asking' ? (
        <div role="group" aria-labelledby={`${ids}-standard`} className="mp-rise mt-6">
          <p id={`${ids}-standard`} className="t-h3 mb-3">
            Go back to the standard? Your {g.label} weights go.
          </p>
          <div className="bleed-x flex gap-0.5">
            <button type="button" autoFocus disabled={busy} onClick={() => setStandard('kept')} data-tone="quiet" className="mp-btn">
              Keep mine
            </button>
            <CtaButton tone="danger" disabled={busy} onClick={() => void save(null)}>
              {busy ? 'Saving…' : 'Use the standard'}
            </CtaButton>
          </div>
        </div>
      ) : (
        <div className="bleed-x mt-5 flex gap-0.5">
          {/* Only a rubric of your own can go back to the standard. */}
          {initial !== null && (
            <button
              type="button"
              autoFocus={standard === 'kept'}
              disabled={busy}
              onClick={() => setStandard('asking')}
              data-tone="quiet"
              className="mp-btn"
            >
              Use the standard
            </button>
          )}
          <CtaButton onClick={() => void save(rows)} disabled={busy || !valid || !dirty}>
            {busy ? 'Saving…' : `Save my ${g.label} card`}
          </CtaButton>
        </div>
      )}
    </Sheet>
  )
}
