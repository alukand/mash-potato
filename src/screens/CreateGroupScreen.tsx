import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { createGroup, fetchMyTasteMode } from '../lib/api'
import type { GroupInfo } from '../lib/api'
import type { TasteMode } from '../lib/rubricCatalog'
import { signOutWithPushCleanup } from '../lib/push'
import { Logo } from '../components/Logo'
import { CtaButton, TasteModePicker, fieldClass } from '../components/ui'

interface CreateGroupScreenProps {
  userId: string
  onCreated: (group: GroupInfo) => void
  /**
   * The mode to preselect. Passed straight from the onboarding picker so the
   * choice you just made is the one you see (fetching it here would race the
   * profile write). Omitted elsewhere: we read your saved mode instead.
   */
  initialTasteMode?: TasteMode | null
  /** When present, this screen was pushed from within the app (Profile →
   *  "create another group") rather than shown as the first-run gate. */
  onBack?: () => void
}

// First-run: name the group. Creating it also seeds membership (owner) and
// an equal-weight rubric via DB triggers. Joining someone else's group needs
// an invite mechanism — a later milestone.

export function CreateGroupScreen({
  userId,
  onCreated,
  initialTasteMode = null,
  onBack,
}: CreateGroupScreenProps) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // null until your personal mode loads, so the picker never shows a guess
  // and then visibly flips under you.
  const [mode, setMode] = useState<TasteMode | null>(initialTasteMode)

  useEffect(() => {
    if (initialTasteMode !== null) return
    let cancelled = false
    fetchMyTasteMode(userId)
      .then((m) => !cancelled && setMode(m))
      .catch(() => !cancelled && setMode('casual'))
    return () => {
      cancelled = true
    }
  }, [userId, initialTasteMode])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (mode === null) return
    setBusy(true)
    setError(null)
    try {
      onCreated(await createGroup(userId, name.trim(), mode))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
      setBusy(false)
    }
  }

  return (
    <div className={`flex min-h-dvh flex-col px-5 pb-10 ${onBack ? 'pt-safe' : 'pt-10'}`}>
      {/* Pushed from inside the app: the way back sits top-left, where every
          other pushed screen keeps it, not under the whole form. */}
      {onBack && (
        <header className="mp-rise mb-6 flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line/60 text-text transition-colors hover:text-teal"
            aria-label="Back"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m15 5-7 7 7 7" />
            </svg>
          </button>
        </header>
      )}
      {/* flex-1 + justify-center keeps the form centred in what is left
          under the header (and in the whole screen when there is none). */}
      <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center">
        <header className="mp-rise mb-8 flex flex-col items-center text-center">
          <Logo className="h-16 w-16" />
          <h1 className="mt-4 font-display text-[28px] font-semibold leading-tight">
            Create a group
          </h1>
          <p className="mt-2 max-w-[300px] text-[13px] leading-snug text-muted">
            You'll rate movies and shows together. Everyone scores privately, then the results
            are revealed at the same time.
          </p>
        </header>

        <form
          onSubmit={handleSubmit}
          className="mp-rise mp-card rounded-[26px] p-6"
          style={{ animationDelay: '80ms' }}
        >
          <label htmlFor="new-group-name" className="mb-2 block text-[13px] font-semibold">Group name</label>
          <input
            id="new-group-name"
            type="text"
            required
            maxLength={80}
            placeholder="e.g. Friday Film Club"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={fieldClass}
          />

          <p className="mb-2 mt-5 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            How this group scores
          </p>
          <TasteModePicker value={mode} onChange={setMode} disabled={busy} />
          <p className="mt-2.5 text-[12px] leading-snug text-muted">
            Everyone in the group scores the same way. The owner can change it later.
          </p>

          {error && (
            <p role="alert" className="mt-3 text-[13px] leading-snug text-coral">
              {error}
            </p>
          )}

          <CtaButton
            type="submit"
            disabled={busy || mode === null || name.trim().length === 0}
            className="mt-4 w-full py-3.5 text-[14px]"
          >
            {busy ? 'Creating…' : 'Create the group'}
          </CtaButton>
          <p className="mt-3 text-[13px] leading-snug text-muted">Next, choose Add friends in your group to find people by their display name.</p>
        </form>

        {!onBack && (
          <p
            className="mp-rise mt-5 text-center text-[13px] leading-snug text-muted"
            style={{ animationDelay: '120ms' }}
          >
            Joining a friend's group instead? Ask them to add you; they can find you by your
            name.
          </p>
        )}

        {/* The first-run gate has no screen behind it: the way out is to
            sign out. */}
        {!onBack && (
          <button
            type="button"
            onClick={() => void signOutWithPushCleanup()}
            className="mp-rise mx-auto mt-2.5 block min-h-11 px-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted transition-colors hover:text-text"
            style={{ animationDelay: '160ms' }}
          >
            Not you? Sign out
          </button>
        )}
      </div>
    </div>
  )
}
