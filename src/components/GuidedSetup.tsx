import { useEffect, useRef, useState } from 'react'
import { browseOpenGroups, completeOnboarding, joinOpenGroup, saveOnboardingRubric } from '../lib/api'
import type { OnboardingProgress, OpenGroup } from '../lib/api'
import { defaultRubricRows } from '../lib/rubricCatalog'
import { Headline } from './Headline'
import { Mascot } from './Mascot'
import { LoadingCards } from './Moments'
import { RubricRowsEditor } from './RubricRowsEditor'
import { BackButton, CtaButton, Problem, fieldClass } from './ui'

interface GuidedSetupProps {
  userId: string
  progress: OnboardingProgress
  onDone: (groupId?: string) => Promise<void>
  /** Replays from You only: leave setup without saving anything. */
  onCancel?: () => void
}

/**
 * Before the app opens: one question to a page. What are you called, what
 * counts for you, and then a group to score with.
 */
export function GuidedSetup({ userId, progress, onDone, onCancel }: GuidedSetupProps) {
  // The server only knows two states, a rubric saved or not: the name travels
  // with the rubric, so its page is this screen's own.
  const [step, setStep] = useState<1 | 2 | 3>(progress.rubricId ? 3 : 1)
  const [displayName, setDisplayName] = useState(progress.displayName === 'Member' ? '' : progress.displayName)
  const [rows, setRows] = useState(progress.rows ?? defaultRubricRows())
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [suggestion, setSuggestion] = useState<OpenGroup | null>(null)
  const [joining, setJoining] = useState(false)
  const [joinRetry, setJoinRetry] = useState(0)
  useEffect(() => {
    if (step !== 3) return
    let stale = false
    setJoining(true); setError(null)
    void (async () => {
      try {
        // A starter group has to take people at once: one that reviews
        // requests would stall setup on an owner's decision.
        const group = (await browseOpenGroups('', true)).find((g) => g.joinPolicy === 'open')
        if (stale) return
        if (!group) throw new Error('no starter group')
        await joinOpenGroup(group.id)
        if (!stale) setSuggestion(group)
      } catch { if (!stale) setError('Our starter group did not answer.') }
      finally { if (!stale) setJoining(false) }
    })()
    return () => { stale = true }
  }, [step, userId, joinRetry])
  function go(to: 1 | 2 | 3) {
    setStep(to)
    setError(null)
    window.scrollTo(0, 0)
  }
  async function save() {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true); setError(null)
    try { await saveOnboardingRubric(displayName, rows); go(3) }
    catch { setError('That did not save. Try again.') }
    finally { inFlight.current = false; setBusy(false) }
  }
  // Both buttons on the last page finish the same way on the server. `land`
  // only says whether the app then opens that group or stays on Home.
  async function finish(groupId?: string, land = true) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      await completeOnboarding(groupId)
      await onDone(land ? groupId : undefined)
    } catch {
      setError('Setup could not finish. Try again.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const back = step === 2 ? () => go(1) : onCancel
  return (
    <main className="mx-auto min-h-dvh w-full max-w-[480px] px-5 pb-12 pt-safe">
      <div className="flex min-h-11 items-center justify-between">
        {back ? <BackButton onClick={back} /> : <span />}
        <span className="t-row">{step} of 3</span>
      </div>

      {step === 1 && (
        <form
          className="mp-rise"
          onSubmit={(e) => {
            e.preventDefault()
            if (displayName.trim()) go(2)
          }}
        >
          <Mascot className="mt-4 w-[172px]" />
          <h1 className="t-h1 mt-6">What should your group call you?</h1>
          <div className="bleed-x mt-7">
            <input
              required
              autoFocus
              maxLength={60}
              autoComplete="nickname"
              aria-label="Your display name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Your name"
              data-size="lg"
              className={fieldClass}
            />
          </div>
          <CtaButton bleed arrow type="submit" disabled={!displayName.trim()} className="mt-0.5">
            Next
          </CtaButton>
        </form>
      )}

      {step === 2 && (
        <section className="mp-rise">
          <h1 className="t-h1 mb-3 mt-6">What makes a film good to you?</h1>
          <RubricRowsEditor rows={rows} onChange={setRows} disabled={busy} reorder={false} />
          {error && <Problem className="bleed-x mt-3">{error}</Problem>}
          <CtaButton bleed arrow disabled={busy || !rows.some((r) => r.enabled && r.weight > 0)} onClick={() => void save()} className="mt-5">
            {busy ? 'Saving…' : 'Save and go on'}
          </CtaButton>
          <p className="t-body mt-4 text-muted">You can change it whenever you like, under You.</p>
        </section>
      )}

      {step === 3 && (
        <section className="mp-rise">
          {joining ? (
            <div className="pt-6">
              <LoadingCards label="Finding you a group…" />
            </div>
          ) : (
            <>
              <h1 className="t-h1 mt-6 break-words">{suggestion ? `You are in ${suggestion.name}.` : 'Now, somebody to score with.'}</h1>
              {suggestion && (
                <>
                  <p className="t-body mt-3">
                    It is our starter group, so there is always somebody to disagree with. Leave it whenever you like, and
                    make one of your own.
                  </p>
                  <p className="t-h2 mt-9">
                    <Headline>Pick a film. Score it blind. Then see everyone else's numbers at once.</Headline>
                  </p>
                </>
              )}
              {error && (
                <Problem className="bleed-x mt-6" onRetry={suggestion ? undefined : () => setJoinRetry((n) => n + 1)}>
                  {error}
                </Problem>
              )}
              <div className="bleed-x mt-9 flex flex-col gap-0.5">
                {suggestion && (
                  <CtaButton arrow disabled={busy} onClick={() => void finish(suggestion.id)}>
                    {busy ? 'One moment…' : 'Score something'}
                  </CtaButton>
                )}
                <CtaButton tone={suggestion ? 'quiet' : 'main'} disabled={busy} onClick={() => void finish(suggestion?.id, false)}>
                  Look around first
                </CtaButton>
              </div>
            </>
          )}
        </section>
      )}
    </main>
  )
}
