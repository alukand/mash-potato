import { useState } from 'react'
import { setGroupGames } from '../lib/api'
import type { GroupInfo } from '../lib/api'
import type { TakesMode } from '../lib/roundGames'
import { ChoiceBands } from './ChoiceBands'
import { SettingLine } from './SettingLine'
import type { LineState } from './SettingLine'
import { Problem, Switch } from './ui'
import { saidWhy } from '../lib/saidWhy'

// How this group plays its rounds (20261003120000): the fight over the
// biggest split, and the best-take vote. The owner switches them; everyone
// else reads how it is set.

const TAKES: { value: TakesMode; name: string; note: string }[] = [
  { value: 'off', name: 'Off', note: 'No takes. The card keeps its one sentence.' },
  {
    value: 'blind',
    name: 'Blind',
    note: "Written with your card and sealed like your scores. Everyone's come out at the Reveal.",
  },
  {
    value: 'after',
    name: 'After the Reveal',
    note: 'Written once the scores are out, so a take can answer them.',
  },
]

export function GroupGamesSettings({
  group,
  isOwner,
  owner,
  onChanged,
  ...line
}: LineState & {
  group: GroupInfo
  isOwner: boolean
  owner: string
  /** Refetch the group list so every screen sees the new settings. */
  onChanged: () => Promise<void>
}) {
  const [fights, setFights] = useState(group.fights)
  const [takesMode, setTakesMode] = useState<TakesMode>(group.takesMode)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedNote, setSavedNote] = useState<string | null>(null)

  async function save(patch: { fights?: boolean; takesMode?: TakesMode }, note: string) {
    setBusy(true)
    setError(null)
    setSavedNote(null)
    const before = { fights, takesMode }
    if (patch.fights !== undefined) setFights(patch.fights)
    if (patch.takesMode !== undefined) setTakesMode(patch.takesMode)
    try {
      await setGroupGames(group.id, patch)
    } catch (err) {
      setFights(before.fights)
      setTakesMode(before.takesMode)
      setError(saidWhy(err, 'That did not change. Try again.'))
      setBusy(false)
      return
    }
    setSavedNote(note)
    // The write stood, so the refresh is on its own: if it fails, the other
    // screens are a step behind until the next one. It must never put the
    // toggles back or report a save that did not fail.
    try {
      await onChanged()
    } catch {
      // Quiet on purpose, see above.
    } finally {
      setBusy(false)
    }
  }

  const takes = takesMode !== 'off'
  const take = TAKES.find((t) => t.value === takesMode)
  return (
    <SettingLine
      name="After the Reveal"
      value={fights && takes ? 'Fights and takes' : fights ? 'Fights' : takes ? 'Takes' : 'Just the scores'}
      {...line}
    >
      <div className="flex items-center justify-between gap-4">
        <h3 className="t-h3 min-w-0">A fight over the biggest split</h3>
        {isOwner ? (
          <Switch
            checked={fights}
            disabled={busy}
            label="A fight over the biggest split"
            onChange={(on) => void save({ fights: on }, on ? 'Fights are on.' : 'Fights are off.')}
          />
        ) : (
          <span className="t-row shrink-0">{fights ? 'On' : 'Off'}</span>
        )}
      </div>
      <p className="t-body mt-1.5 text-muted">
        When a Reveal splits by three points or more on one category, the top and the bottom score each make one argument,
        and everyone else who played picks the winner. It takes three locked cards: two to fight, one to judge.
      </p>

      <h3 className="t-h3 pt-8">The best take</h3>
      <p className="t-body mt-1.5 text-muted">
        Everyone writes one and the group votes for the best. Votes stay sealed, and close a day after the Reveal.
      </p>
      {isOwner ? (
        <>
          <ChoiceBands
            label="The best take"
            value={takesMode}
            options={TAKES}
            disabled={busy}
            onChange={(next) => void save({ takesMode: next }, next === 'off' ? 'Takes are off.' : 'Saved. It starts with the next round.')}
            className="mt-3"
          />
          <p className="t-small mt-2.5 text-muted">A round keeps the setting it started with.</p>
        </>
      ) : (
        <p className="t-body mt-3">
          <span className="font-bold">{take?.name}.</span> {take?.note} {owner} sets both of these.
        </p>
      )}
      {error && <Problem className="bleed-x mt-3">{error}</Problem>}
      {savedNote && !error && (
        <p role="status" className="mp-save-confirm t-body mt-3 !font-bold">
          {savedNote}
        </p>
      )}
    </SettingLine>
  )
}
