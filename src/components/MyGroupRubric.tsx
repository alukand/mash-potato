import { useState } from 'react'
import { TASTE_MODES, defaultRubricRows, rubricLine } from '../lib/rubricCatalog'
import { Ask } from './Ask'
import { RubricRowsEditor } from './RubricRowsEditor'
import { SettingLine } from './SettingLine'
import type { LineState } from './SettingLine'
import { Action, Chevron, CloseIcon, CtaButton, PlusIcon, Problem, fieldClass } from './ui'
import type { GroupRubric } from '../hooks/useGroupRubric'
import { saidWhy } from '../lib/saidWhy'

/** Your own weights in this group: what your half of the mash is made of. */
export function MyGroupRubric({ rubric, ...line }: LineState & { rubric: GroupRubric }) {
  const on = (rubric.rows ?? []).filter((r) => r.enabled && r.weight > 0).sort((a, b) => b.weight - a.weight)
  const value = rubric.dirty
    ? 'Not saved yet'
    : on.length > 1 && on[0].weight > on[1].weight
      ? `${on[0].label} first`
      : on.length > 0
        ? `${on.length} ${on.length === 1 ? 'category' : 'categories'}`
        : undefined
  return (
    <SettingLine name="How you score" value={value} {...line}>
      <Editor rubric={rubric} />
    </SettingLine>
  )
}

function Editor({ rubric }: { rubric: GroupRubric }) {
  const { rows, setRows, presets, dirty } = rubric
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [justSaved, setJustSaved] = useState(false)
  const [starting, setStarting] = useState(false)
  /** A starting point waiting for "yes, replace my unsaved ones". */
  const [replacing, setReplacing] = useState<{ name: string; rows: () => NonNullable<GroupRubric['rows']> } | null>(null)
  /** The editor fixes its scale when it mounts, so a new set of weights gets a new editor. */
  const [startedOver, setStartedOver] = useState(0)
  const [copying, setCopying] = useState(false)
  const [copyName, setCopyName] = useState('')
  /** The name of the copy just kept. */
  const [copied, setCopied] = useState<string | null>(null)
  const [copyBusy, setCopyBusy] = useState(false)

  if (rows === null) {
    return rubric.error ? (
      <Problem className="bleed-x" onRetry={() => void rubric.load()}>
        {rubric.error}
      </Problem>
    ) : (
      <p role="status" className="t-body text-muted">
        Getting your weights…
      </p>
    )
  }

  const nothingCounts = !rows.some((r) => r.enabled && r.weight > 0)

  async function save() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await rubric.save()
      setJustSaved(true)
      setTimeout(() => setJustSaved(false), 2000)
    } catch (err) {
      setError(saidWhy(err, 'Your weights did not save. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  async function saveCopy() {
    if (copyBusy || busy || copyName.trim().length === 0 || nothingCounts) return
    setCopyBusy(true)
    setError(null)
    try {
      await rubric.saveCopy(copyName.trim())
      setCopied(copyName.trim())
      setCopyName('')
      setCopying(false)
    } catch (err) {
      setError(saidWhy(err, 'That copy did not save. Try again.'))
    } finally {
      setCopyBusy(false)
    }
  }

  const starts = [
    { id: 'default', name: "The app's own", rows: defaultRubricRows },
    ...presets.map((p) => ({ id: p.id, name: p.name, rows: () => p.rows.map((r) => ({ ...r })) })),
  ]
  const use = (start: { rows: () => NonNullable<GroupRubric['rows']> }) => {
    setRows(start.rows())
    setStartedOver((n) => n + 1)
    setReplacing(null)
    setStarting(false)
  }

  return (
    <div>
      <p className="t-body !font-bold">{rubricLine(rows)}</p>
      <Action expanded={starting} icon={<Chevron open={starting} />} disabled={busy} onClick={() => { setStarting(!starting); setReplacing(null) }}>
        Start from a saved rubric
      </Action>
      {starting &&
        (replacing ? (
          <div className="pb-6 pt-1">
            <Ask
              tone="quiet"
              question={`Start over from ${replacing.name}?`}
              note="The changes you have not saved will be gone."
              yes={`Use ${replacing.name}`}
              no="Keep my changes"
              onYes={() => use(replacing)}
              onNo={() => setReplacing(null)}
            />
          </div>
        ) : (
          <ul className="bleed-x mp-rise mb-6 flex flex-col gap-0.5">
            {starts.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  disabled={busy || copyBusy}
                  // it replaces every band below, so unsaved ones are asked about first
                  onClick={() => (dirty ? setReplacing(s) : use(s))}
                  className="min-h-16 w-full bg-surface px-5 py-2.5 text-left active:bg-surface-2"
                >
                  <span className="t-row block break-words">{s.name}</span>
                  <span className="t-small mt-0.5 block text-muted">{rubricLine(s.rows())}</span>
                </button>
              </li>
            ))}
          </ul>
        ))}

      <div className="pt-2">
        <RubricRowsEditor key={startedOver} rows={rows} onChange={setRows} disabled={busy} />
      </div>

      {error && <Problem className="bleed-x mt-0.5">{error}</Problem>}
      {/* Once there is something to save. It stands on the tab bar for as long
          as you are in here, so it is in reach of the first band as well. */}
      {(dirty || busy || justSaved) && (
        <div className="bleed-x sticky z-10 bg-bg pt-0.5" style={{ bottom: 'calc(60px + env(safe-area-inset-bottom))' }}>
          <CtaButton disabled={busy || !dirty || nothingCounts} onClick={() => void save()}>
            {busy ? 'Saving…' : dirty ? 'Save how I score' : 'Saved'}
          </CtaButton>
        </div>
      )}

      <Action
        expanded={copying}
        icon={copying ? <CloseIcon /> : <PlusIcon />}
        disabled={busy || nothingCounts}
        onClick={() => {
          setCopying(!copying)
          setCopyName('')
          setCopied(null)
        }}
      >
        Keep a copy for other groups
      </Action>
      {copying && (
        <div className="bleed-x mp-rise mb-3">
          <input
            type="text"
            autoFocus
            maxLength={40}
            aria-label="What to call the copy"
            placeholder="What is it called?"
            value={copyName}
            onChange={(e) => setCopyName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void saveCopy()}
            className={fieldClass}
            style={{ minHeight: 60, paddingInline: 20 }}
          />
          {copyName.trim().length > 0 && (
            <CtaButton tone="quiet" disabled={copyBusy} onClick={() => void saveCopy()} className="mt-0.5">
              {copyBusy ? 'Saving…' : 'Save the copy'}
            </CtaButton>
          )}
        </div>
      )}
      {copied && (
        <p role="status" className="mp-save-confirm t-body mb-3 !font-bold">
          Saved as {copied}.
        </p>
      )}
      <p className="t-small mt-1 text-muted">
        Copies are kept on You, in Settings, under How you score. Your favorite there is what you start with in a new {TASTE_MODES.buff.plural} group.
      </p>
    </div>
  )
}
