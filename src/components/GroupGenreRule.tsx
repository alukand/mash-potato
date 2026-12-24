import { useState } from 'react'
import { setGroupGenreRule } from '../lib/api'
import type { GroupInfo } from '../lib/api'
import { genreOrderText } from '../lib/genres'
import type { GenreRule } from '../lib/genres'
import { ChoiceBands } from './ChoiceBands'
import { Problem } from './ui'
import { saidWhy } from '../lib/saidWhy'

// Which genre picks a round's rubric in this group: TMDB's first-listed
// genre, or our order. The owner changes it; everyone reads it. A round keeps
// the genre it started with.
export function GroupGenreRule({
  group,
  isOwner,
  owner,
  onChanged,
}: {
  group: GroupInfo
  isOwner: boolean
  owner: string
  onChanged: () => Promise<void>
}) {
  const [rule, setRule] = useState<GenreRule>(group.genreRule)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function change(next: GenreRule) {
    if (busy || rule === next) return
    const prev = rule
    setBusy(true)
    setError(null)
    setRule(next)
    try {
      await setGroupGenreRule(group.id, next)
    } catch (err) {
      setRule(prev)
      setError(saidWhy(err, 'That did not change. Try again.'))
      setBusy(false)
      return
    }
    // The write stood, so the refresh is on its own: if it fails, the other
    // screens are a step behind until the next one. It must never put the
    // choice back or report a save that did not fail.
    try {
      await onChanged()
    } catch {
      // Quiet on purpose, see above.
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="pt-7">
      <h3 className="t-h3">When a film has two genres</h3>
      <p className="t-body mt-1 text-muted">
        {group.tasteMode === 'casual'
          ? 'Every genre has its own card (a horror night adds Fear Factor), and most films have more than one genre.'
          : 'Every genre has its own rubric, and you can each make your own for it. Most films have more than one genre.'}
      </p>
      {isOwner ? (
        <ChoiceBands
          label="Which genre a round is scored as"
          value={rule}
          disabled={busy}
          onChange={(next) => void change(next)}
          className="mt-3"
          options={[
            { value: 'first', name: 'Go by its main genre', note: 'The first one TMDB lists for it.' },
            { value: 'order', name: 'Go by our fixed order', note: `${genreOrderText()}.` },
          ]}
        />
      ) : (
        // A member cannot change this, so it is one sentence, not a control
        // that looks switched off.
        <p className="t-body mt-3">
          {rule === 'order'
            ? `Here a round goes by our fixed order: ${genreOrderText()}.`
            : "Here a round goes by the film's main genre."}{' '}
          {owner} sets this.
        </p>
      )}
      {error && <Problem className="bleed-x mt-0.5">{error}</Problem>}
    </div>
  )
}
