import { useEffect, useRef, useState } from 'react'
import { deleteRubricPreset, fetchMyRubricPresets, savePersonalRubric, setFavoriteRubricPreset } from '../lib/api'
import type { GroupRubricRow, UserRubricPreset } from '../lib/api'
import { defaultRubricRows, rubricLine, TASTE_MODES } from '../lib/rubricCatalog'
import { Ask } from './Ask'
import { Action, Arrow, CheckIcon, CtaButton, PlusIcon, Problem, Switch, fieldClass } from './ui'
import { RubricRowsEditor } from './RubricRowsEditor'
import { saidWhy } from '../lib/saidWhy'

interface Draft { id: string | null; name: string; rows: GroupRubricRow[] }

/** Your own rubrics: saved sets of weights, one of them your favorite. */
export function PersonalRubrics({ userId }: { userId: string }) {
  const [presets, setPresets] = useState<UserRubricPreset[] | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [original, setOriginal] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [retry, setRetry] = useState(0)
  const dirty = draft !== null && JSON.stringify(draft) !== original
  const valid = draft !== null && draft.name.trim().length > 0 && draft.rows.some((r) => r.enabled && r.weight > 0)
  // The saved rubric behind the edit form. Undefined while creating one.
  const editing = draft?.id ? presets?.find((p) => p.id === draft.id) : undefined

  useEffect(() => {
    let stale = false
    setError(null)
    fetchMyRubricPresets(userId).then((p) => !stale && setPresets(p)).catch(() => !stale && setError('Your rubrics could not load.'))
    return () => { stale = true }
  }, [userId, retry])

  function edit(preset?: UserRubricPreset, copy = false) {
    const next: Draft = { id: copy ? null : preset?.id ?? null, name: copy ? `${preset?.name ?? ''} copy`.slice(0, 40) : preset?.name ?? '', rows: (preset?.rows ?? defaultRubricRows()).map((r) => ({ ...r })) }
    setDraft(next)
    setOriginal(JSON.stringify(next))
    setError(null)
    setNotice(null)
    setConfirmDelete(null)
    setConfirmDiscard(false)
  }

  async function act(action: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    setNotice(null)
    try { await action() } catch (err) { setError(saidWhy(err, 'That did not save. Try again.')) }
    finally { inFlight.current = false; setBusy(false) }
  }

  async function save() {
    if (!draft || !valid) return
    // One answer at a time: saving closes an open delete question.
    setConfirmDelete(null)
    if (presets?.some((p) => p.id !== draft.id && p.name.toLowerCase() === draft.name.trim().toLowerCase())) {
      setError('You already have a rubric with that name. Choose another name.')
      return
    }
    await act(async () => {
      const id = await savePersonalRubric(userId, draft.id, draft.name, draft.rows)
      setPresets((list) => [...(list ?? []).filter((p) => p.id !== id), { id, name: draft.name.trim(), rows: draft.rows, isFavorite: list?.find((p) => p.id === id)?.isFavorite ?? false }])
      setDraft(null)
      setNotice('Saved. Groups you are already in keep their weights.')
    })
  }

  async function favorite(p: UserRubricPreset) {
    await act(async () => {
      await setFavoriteRubricPreset(userId, p.isFavorite ? null : p.id)
      setPresets(await fetchMyRubricPresets(userId))
    })
  }

  async function remove(p: UserRubricPreset) {
    await act(async () => {
      await deleteRubricPreset(userId, p.id)
      setPresets((list) => list?.filter((item) => item.id !== p.id) ?? [])
      setConfirmDelete(null)
      setDraft(null)
      setNotice('Rubric deleted.')
    })
  }

  if (draft) {
    return (
      // Keyed so a copy opens as a fresh form, back at its name field.
      <form
        key={draft.id ?? 'new'}
        className="mp-rise"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <fieldset disabled={busy}>
          <legend className="t-h3 mb-4">{draft.id ? 'Edit rubric' : 'New rubric'}</legend>
          <label htmlFor="rubric-name" className="t-row mb-2 block">
            Name
          </label>
          <input
            id="rubric-name"
            type="text"
            autoFocus
            required
            maxLength={40}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder="Story comes first"
            className={`mb-7 ${fieldClass}`}
          />
          <RubricRowsEditor rows={draft.rows} onChange={(rows) => setDraft({ ...draft, rows })} disabled={busy} />
          {error && <Problem className="bleed-x mt-3">{error}</Problem>}
          {confirmDiscard ? (
            <div className="mt-6">
              <Ask
                question="Discard your changes?"
                yes="Discard them"
                no="Keep editing"
                onYes={() => {
                  setDraft(null)
                  setConfirmDiscard(false)
                }}
                onNo={() => setConfirmDiscard(false)}
              />
            </div>
          ) : (
            <div className="bleed-x mt-5 flex gap-0.5">
              <CtaButton tone="quiet" onClick={() => (dirty ? setConfirmDiscard(true) : setDraft(null))}>
                Cancel
              </CtaButton>
              <CtaButton type="submit" disabled={busy || !valid || (draft.id !== null && !dirty)}>
                {busy && confirmDelete === null ? 'Saving…' : 'Save rubric'}
              </CtaButton>
            </div>
          )}
          {/* A copy takes what is in the form and stays unsaved, so nothing typed is lost. */}
          {editing && (
            <div className="pt-8">
              <Action
                onClick={() => {
                  edit({ ...editing, name: draft.name, rows: draft.rows }, true)
                  if (dirty) setOriginal('')
                }}
              >
                Make a copy
              </Action>
              {confirmDelete === editing.id ? (
                <div className="py-3">
                  <Ask
                    question={`Delete “${editing.name}”?`}
                    note="Groups that already use these weights keep them."
                    yes="Delete it"
                    no="Keep it"
                    busy={busy}
                    busyLabel="Deleting…"
                    onYes={() => void remove(editing)}
                    onNo={() => setConfirmDelete(null)}
                  />
                </div>
              ) : (
                <Action onClick={() => setConfirmDelete(editing.id)} icon={null}>
                  Delete this rubric
                </Action>
              )}
            </div>
          )}
        </fieldset>
      </form>
    )
  }

  return (
    <div>
      <h3 className="t-h3 mb-1.5">Your rubrics</h3>
      <p className="t-body text-muted">
        Your own weights for {TASTE_MODES.buff.plural} groups. Your favorite goes with you into every group you start or
        join. To use one in a group you are already in, open that group's Settings.
      </p>
      {error && (
        <Problem className="bleed-x mt-4" onRetry={presets === null ? () => setRetry((n) => n + 1) : undefined}>
          {error}
        </Problem>
      )}
      {notice && (
        <p role="status" className="t-row mt-4 flex items-center gap-2.5">
          <CheckIcon /> {notice}
        </p>
      )}
      {presets === null
        ? !error && <p className="t-body mt-4 text-muted">Loading your rubrics…</p>
        : presets.length > 0 && (
            <ul className="bleed-x mt-5 flex flex-col gap-0.5">
              {[...presets]
                .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || a.name.localeCompare(b.name))
                .map((p) => (
                  <li key={p.id} className="bg-surface">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => edit(p)}
                      className="mp-row flex w-full items-center gap-4 px-5 pb-2 pt-4 text-left"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="t-h3 block break-words">{p.name}</span>
                        <span className="t-small mt-1 block text-muted">{rubricLine(p.rows)}</span>
                      </span>
                      <Arrow />
                    </button>
                    <label className="flex min-h-12 items-center justify-between gap-4 px-5 pb-2">
                      <span className="t-body">Use it for new groups</span>
                      <Switch checked={p.isFavorite} disabled={busy} onChange={() => void favorite(p)} label={`Use ${p.name} for new groups`} />
                    </label>
                  </li>
                ))}
            </ul>
          )}
      <Action disabled={busy || presets === null} onClick={() => edit()} icon={<PlusIcon />} className="mt-2">
        New rubric
      </Action>
    </div>
  )
}
