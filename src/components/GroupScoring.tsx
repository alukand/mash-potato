import { useState } from 'react'
import { setGroupTasteMode } from '../lib/api'
import type { GroupInfo } from '../lib/api'
import { TASTE_MODES, mashRubrics } from '../lib/rubricCatalog'
import type { TasteMode } from '../lib/rubricCatalog'
import { Ask } from './Ask'
import { CategoryLegend } from './CategoryLegend'
import { GroupGenreRule } from './GroupGenreRule'
import { SettingLine } from './SettingLine'
import type { LineState } from './SettingLine'
import { Problem, TasteModePicker } from './ui'
import type { GroupRubric } from '../hooks/useGroupRubric'
import { WeightBands } from './WeightBands'
import { saidWhy } from '../lib/saidWhy'

interface GroupScoringProps {
  group: GroupInfo
  isOwner: boolean
  owner: string
  userId: string
  rubric: GroupRubric
  onChanged: () => Promise<void>
}

/**
 * How a group scores is the GROUP's choice, not each member's. Cinephiles keep
 * a rubric each, and the group's is the mash: each category's weight is the
 * mean across members, counting 0 for anyone who does not carry it
 * (rubricCatalog.mashRubrics). Normies all carry the same three rows.
 */
export function GroupScoring({ open, onToggle, ...props }: GroupScoringProps & LineState) {
  return (
    <SettingLine name="How the group scores" value={TASTE_MODES[props.group.tasteMode].plural} open={open} onToggle={onToggle}>
      <Scoring {...props} />
    </SettingLine>
  )
}

function Scoring({ group, isOwner, owner, userId, rubric, onChanged }: GroupScoringProps) {
  const isCasual = group.tasteMode === 'casual'
  const other: TasteMode = isCasual ? 'buff' : 'casual'
  const [draft, setDraft] = useState<TasteMode | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { rows, others, dirty } = rubric
  // Live: the group's mashed rubric with YOUR current (unsaved) edits in it.
  const mashed = rows === null ? [] : mashRubrics([...others, { userId, rows }])
  const mine = new Map((rows ?? []).filter((r) => r.enabled).map((r) => [r.key, r.weight]))
  const count = others.length + 1

  // Confirmed switch: the DB trigger re-seeds every member's rubric for this
  // group, so tuned weights go. Past rounds keep their own snapshots.
  async function switchMode(next: TasteMode) {
    setBusy(true)
    setError(null)
    try {
      await setGroupTasteMode(group.id, next)
    } catch (err) {
      setError(saidWhy(err, 'The switch did not go through. Try again.'))
      setBusy(false)
      return
    }
    // The switch stood. Everything after it is a refresh, and a refresh that
    // fails is not a failed switch (it was once reported as one).
    setDraft(null)
    setBusy(false)
    // rubrics were rewritten server-side: drop the old rows, pull the new
    rubric.forget()
    try {
      await onChanged()
    } catch {
      // the switch stood
    }
    await rubric.load()
  }

  return (
    <div>
      {isOwner ? (
        <>
          <TasteModePicker
            value={draft ?? group.tasteMode}
            onChange={(mode) => {
              setError(null)
              setDraft(mode === group.tasteMode ? null : mode)
            }}
            disabled={busy}
            className="bleed-x"
          />
          {draft !== null && draft !== group.tasteMode && (
            <div className="pt-5">
              <Ask
                question={`Switch ${group.name} to ${TASTE_MODES[draft].plural}?`}
                note="Everyone's rubric for this group starts over on the new set. Past rounds keep the rubric they were scored under."
                yes={`Switch to ${TASTE_MODES[draft].plural}`}
                no={`Stay ${TASTE_MODES[group.tasteMode].plural}`}
                busy={busy}
                busyLabel="Switching…"
                onYes={() => void switchMode(draft)}
                onNo={() => {
                  setDraft(null)
                  setError(null)
                }}
              />
              {error && <Problem className="bleed-x mt-0.5">{error}</Problem>}
            </div>
          )}
        </>
      ) : (
        // The door to the other mode: without it a member has no sign it exists.
        <p className="t-body">
          {TASTE_MODES[group.tasteMode].blurb}{' '}
          <span className="text-muted">
            {isCasual
              ? `${TASTE_MODES[other].plural} score seven categories instead, each with its own weight.`
              : `${TASTE_MODES[other].plural} score three quick calls instead, with nothing to set.`}{' '}
            {owner} can switch the group over.
          </span>
        </p>
      )}

      <h3 className="t-h3 pt-9">{isCasual || others.length === 0 ? 'What counts' : 'What counts, all of you mashed'}</h3>
      {dirty && (
        // These numbers follow your unsaved dragging. Say so, or it looks as
        // if they changed for the whole group already.
        <p className="t-body mt-1 !font-bold">This is with your new weights, which only you see until you save them.</p>
      )}
      <div className="pt-3">
        {rows === null ? (
          rubric.error ? (
            <Problem className="bleed-x" onRetry={() => void rubric.load()}>
              {rubric.error}
            </Problem>
          ) : (
            <p role="status" className="t-body text-muted">
              Getting everyone's weights…
            </p>
          )
        ) : (
          <WeightBands
            rows={mashed.map((r) => ({
              key: r.key,
              label: r.label,
              weight: r.weight,
              // The answer to "why is my favourite so small?"
              ...(isCasual || others.length === 0 ? {} : { mine: mine.get(r.key) ?? 0 }),
            }))}
          />
        )}
      </div>
      {isCasual ? (
        <p className="t-body mt-3 text-muted">Everyone scores these three, and a genre night adds one of its own.</p>
      ) : (
        others.length > 0 && (
          // The one place the mash is explained. With nobody to share it with
          // there is nothing to explain.
          <p className="t-body mt-3 text-muted">
            Each one is shared out over all {count} of you, whether or not you all carry it. So a category only you picked
            counts about {count} times less here than on your own card.
          </p>
        )
      )}
      <CategoryLegend entries={mashed} className="mt-1" />
      <GroupGenreRule group={group} isOwner={isOwner} owner={owner} onChanged={onChanged} />
    </div>
  )
}
