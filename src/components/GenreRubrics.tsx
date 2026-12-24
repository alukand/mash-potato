import { useEffect, useState } from 'react'
import { fetchMyGenreRubrics, fetchMyGenreRule, setMyGenreRule } from '../lib/api'
import type { GroupRubricRow } from '../lib/api'
import { GENRES, genreOrderText } from '../lib/genres'
import type { GenreKey, GenreRule } from '../lib/genres'
import type { TasteMode } from '../lib/rubricCatalog'
import { GenreRubricSheet } from './GenreRubricSheet'
import { CheckIcon, Problem } from './ui'
import { saidWhy } from '../lib/saidWhy'

// Profile: which genre leads your solo ratings, and your own rubric for each
// genre (Cinephiles). A genre rubric is yours everywhere: solo and in every
// group you're in. Normies score each genre's standard card and set nothing.
export function GenreRubrics({ userId, mode }: { userId: string; mode: TasteMode | null }) {
  const [rule, setRule] = useState<GenreRule | null>(null)
  const [mine, setMine] = useState<Map<GenreKey, GroupRubricRow[] | null> | null>(null)
  const [editing, setEditing] = useState<GenreKey | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let stale = false
    Promise.all([fetchMyGenreRule(userId), fetchMyGenreRubrics(userId)])
      .then(([r, m]) => {
        if (stale) return
        setRule(r)
        setMine(m)
      })
      .catch(() => !stale && setError('Your genre rubrics could not load.'))
    return () => {
      stale = true
    }
  }, [userId])

  async function changeRule(next: GenreRule) {
    if (busy || rule === next) return
    const prev = rule
    setBusy(true)
    setError(null)
    setRule(next)
    try {
      await setMyGenreRule(userId, next)
    } catch (err) {
      setRule(prev)
      setError(saidWhy(err, 'That did not change. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <h3 className="t-row">When a title has several genres</h3>
      <p className="t-body mt-1.5 text-muted">A solo rating is scored as one of them. Each group decides for its own rounds.</p>
      <div role="radiogroup" aria-label="Which genre a solo rating is scored as" className="mt-3 flex flex-wrap gap-2">
        {(['first', 'order'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={rule === value}
            disabled={busy || rule === null}
            onClick={() => void changeRule(value)}
            className="mp-chip"
          >
            {value === 'first' ? "The title's main genre" : 'Our fixed order'}
          </button>
        ))}
      </div>
      {error && <Problem className="bleed-x mt-3">{error}</Problem>}
      {rule === 'order' && <p className="t-small mt-3 text-muted">Our order: {genreOrderText()}.</p>}

      <h3 className="t-row mt-8">Your own card for a genre</h3>
      {mode === null ? (
        // Taste mode not loaded yet: wait, rather than guess the Cinephile editor.
        <p className="t-body mt-1.5 text-muted">Loading…</p>
      ) : mode === 'casual' ? (
        <p className="t-body mt-1.5 text-muted">
          Normies score each genre's standard card: a horror film adds Fear Factor, a documentary scores Editing in place
          of Writing. Switch to Cinephile to make your own.
        </p>
      ) : (
        <>
          <p className="t-body mt-1.5 text-muted">
            Every genre starts from its standard. Make one your own and it is used for that genre everywhere, alone and in
            all your groups.
          </p>
          {mine === null ? (
            !error && <p className="t-body mt-3 text-muted">Loading…</p>
          ) : (
            <ul className="mt-4 flex flex-wrap gap-2">
              {GENRES.map((g) => {
                const own = Boolean(mine.get(g.key))
                return (
                  <li key={g.key}>
                    <button
                      type="button"
                      onClick={() => setEditing(g.key)}
                      aria-label={`${g.label}, ${own ? 'your own card' : 'the standard'}`}
                      data-on={own || undefined}
                      className="mp-chip"
                    >
                      {own && <CheckIcon size={16} />}
                      {g.label}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}

      {editing && (
        <GenreRubricSheet
          userId={userId}
          genre={editing}
          initial={mine?.get(editing) ?? null}
          onSaved={(rows) => {
            setMine((prev) => new Map(prev ?? []).set(editing, rows))
            setEditing(null)
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}
