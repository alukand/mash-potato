import { useEffect, useRef, useState } from 'react'
import { deleteRubricPreset, fetchMyRubricPresets, savePersonalRubric, setFavoriteRubricPreset } from '../lib/api'
import type { GroupInfo, GroupRubricRow, UserRubricPreset } from '../lib/api'
import { defaultRubricRows, TASTE_MODES } from '../lib/rubricCatalog'
import { CtaButton, fieldClass } from './ui'
import { RubricRowsEditor } from './RubricRowsEditor'
import { RubricMix } from './RubricMix'
import { SuccessMark } from './Moments'

interface Draft { id: string | null; name: string; rows: GroupRubricRow[] }
const categoryCount = (n: number) => `${n} ${n === 1 ? 'category' : 'categories'}`

export function PersonalRubrics({ userId, groups, onOpenGroup }: {
  userId: string
  groups: GroupInfo[]
  onOpenGroup: (id: string) => void
}) {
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
    fetchMyRubricPresets(userId).then((p) => !stale && setPresets(p)).catch(() => !stale && setError('Could not load your rubrics. Try again.'))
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
    try { await action() } catch (err) { setError(err instanceof Error ? err.message : 'Could not save changes. Try again.') }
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
      setNotice('Rubric saved. Existing groups keep their current weights.')
    })
  }

  return (
    <div>
      <p className="mb-4 text-[13px] leading-snug text-muted">Save your own sets of categories and weights for {TASTE_MODES.buff.plural} groups. Your favorite is used when you create or join one. These do not change your solo card.</p>
      {error && <div role="alert" className="mb-3 text-[13px] text-coral">{error}{presets === null && <button type="button" onClick={() => setRetry((n) => n + 1)} className="min-h-11 px-2 underline">Try again</button>}</div>}
      {notice && <div role="status" className="mb-4 flex items-center gap-3 rounded-2xl bg-teal/10 p-3 text-[13px] text-teal"><SuccessMark size={28} /><p>{notice}</p></div>}
      {draft ? (
        // Keyed so a copy opens as a fresh form, back at its name field.
        <form key={draft.id ?? 'new'} className="mp-rise" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <fieldset disabled={busy}>
            <legend className="mb-3 text-[15px] font-semibold">{draft.id ? 'Edit rubric' : 'New rubric'}</legend>
            <label className="mb-4 block text-[13px] font-semibold">Rubric name<input type="text" autoFocus required maxLength={40} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Story comes first" className={`mt-1.5 ${fieldClass}`} /></label>
            <RubricRowsEditor rows={draft.rows} onChange={(rows) => setDraft({ ...draft, rows })} disabled={busy} />
            {/* The form runs several screens, so the error is repeated here, by the button that raised it. */}
            {error && <p role="alert" className="mt-3 text-[13px] text-coral">{error}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <CtaButton type="submit" disabled={busy || !valid || (draft.id !== null && !dirty)} className="min-h-11 flex-1 px-4 text-[13px]">{busy && confirmDelete === null ? 'Saving…' : 'Save rubric'}</CtaButton>
              <button type="button" onClick={() => dirty ? setConfirmDiscard(true) : setDraft(null)} className="min-h-11 rounded-full border border-line px-4 text-[13px] text-muted">Cancel</button>
            </div>
            {confirmDiscard && <div className="mp-rise mt-3 text-[13px]"><p>Discard your unsaved rubric changes?</p><div className="mt-2 flex flex-wrap gap-2"><button type="button" onClick={() => setConfirmDiscard(false)} className="min-h-11 px-3 text-teal">Keep editing</button><button type="button" onClick={() => { setDraft(null); setConfirmDiscard(false) }} className="min-h-11 px-3 text-coral">Discard changes</button></div></div>}
            {/* Copy and Delete sit here, off the list rows. A copy takes what is in the form and stays unsaved, so nothing typed is lost. */}
            {editing && <div className="mt-4 border-t border-line/50 pt-4">
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => { edit({ ...editing, name: draft.name, rows: draft.rows }, true); if (dirty) setOriginal('') }} aria-label={`Make a copy of ${editing.name}`} className="min-h-11 px-3 text-[13px] text-muted">Copy</button>
                <button type="button" onClick={() => setConfirmDelete(editing.id)} aria-label={`Delete ${editing.name}`} className="min-h-11 px-3 text-[13px] text-muted hover:text-coral">Delete</button>
              </div>
              {confirmDelete === editing.id && <div className="mp-rise mt-2 text-[13px]"><p>Delete “{editing.name}”? Existing group weights stay as they are.</p><div className="mt-2 flex gap-2"><button type="button" onClick={() => setConfirmDelete(null)} className="min-h-11 px-3 text-muted">Keep rubric</button><button type="button" onClick={() => void act(async () => { await deleteRubricPreset(userId, editing.id); setPresets((list) => list?.filter((item) => item.id !== editing.id) ?? []); setConfirmDelete(null); setDraft(null); setNotice('Rubric deleted.') })} className="min-h-11 px-3 text-coral">{busy ? 'Deleting…' : 'Delete rubric'}</button></div></div>}
            </div>}
          </fieldset>
        </form>
      ) : (
        <>
          {presets === null ? !error && <p className="text-[13px] text-muted">Loading rubrics…</p> : presets.length === 0 ? <p className="mb-3 text-[13px] text-muted">No saved rubrics yet. Start with the seven core categories and make them yours.</p> : (
            <div className="divide-y divide-line/50">
              {[...presets].sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || a.name.localeCompare(b.name)).map((p) => (
                <div key={p.id} className="py-3">
                  <p className="break-words text-[15px] font-semibold">{p.name}</p>
                  <RubricMix rows={p.rows} compact />
                  <p className="mt-1 text-[12px] text-muted">{categoryCount(p.rows.filter((r) => r.enabled).length)}{p.isFavorite && <span className="ml-2 text-gold">★ Favorite for new groups</span>}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" disabled={busy} onClick={() => edit(p)} aria-label={`Edit ${p.name}`} className="min-h-11 rounded-full border border-line px-4 text-[13px] font-semibold text-teal disabled:opacity-50">Edit</button>
                    <button type="button" disabled={busy} onClick={() => void act(async () => { await setFavoriteRubricPreset(userId, p.isFavorite ? null : p.id); setPresets(await fetchMyRubricPresets(userId)); setNotice(p.isFavorite ? 'Favorite cleared. New groups use the app default.' : `${p.name} is your favorite for new ${TASTE_MODES.buff.plural} groups.`) })} aria-pressed={p.isFavorite} className="min-h-11 rounded-full border border-line px-3 text-[13px] text-gold disabled:opacity-50">{p.isFavorite ? 'Remove favorite' : 'Make favorite'}</button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <button type="button" disabled={busy || presets === null} onClick={() => edit()} className="mt-3 min-h-11 w-full rounded-full border border-gold/40 px-4 text-[13px] font-semibold text-gold disabled:opacity-50">+ New rubric</button>
          {groups.some((g) => g.tasteMode === 'buff') && <div className="mt-5"><p className="text-[13px] font-semibold">Use a saved rubric in an existing group</p><p className="mt-1 text-[12px] text-muted">Open a group, choose Edit my rubric, then load a saved rubric and save your group weights.</p><div className="mt-2 flex flex-wrap gap-2">{groups.filter((g) => g.tasteMode === 'buff').map((g) => <button key={g.id} type="button" onClick={() => onOpenGroup(g.id)} className="min-h-11 max-w-full rounded-full border border-line px-3 text-[13px] text-teal"><span className="block truncate">{g.name} →</span></button>)}</div></div>}
        </>
      )}
    </div>
  )
}
