import { useRef, useState } from 'react'
import { requestEmailChange, verifyEmailChange } from '../lib/api'
import { SettingLine } from './SettingLine'
import type { LineState } from './SettingLine'
import { CheckIcon, CtaButton, Problem, fieldClass } from './ui'
import { saidWhy } from '../lib/saidWhy'

/** Two steps: the new address, then the code that was sent to it. */
export function EmailSetting({ email, onEmail, ...line }: LineState & { email: string | null; onEmail: (email: string) => void }) {
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [next, setNext] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [changed, setChanged] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Bumped whenever the line closes, so a request still in flight can tell it
  // was walked away from and leave the form where it was.
  const attempt = useRef(0)

  function reset() {
    attempt.current += 1
    setSentTo(null)
    setCode('')
    setError(null)
    setChanged(false)
  }

  async function send() {
    const mine = attempt.current
    const to = next.trim()
    setBusy(true)
    setError(null)
    try {
      await requestEmailChange(to)
      if (mine === attempt.current) setSentTo(to)
    } catch (err) {
      if (mine === attempt.current) setError(saidWhy(err, 'The code could not be sent. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  async function confirm(to: string) {
    setBusy(true)
    setError(null)
    try {
      await verifyEmailChange(to, code.trim())
      onEmail(to)
      setNext('')
      reset()
      setChanged(true)
    } catch (err) {
      setError(saidWhy(err, 'That code did not work. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingLine
      name="Email"
      value={email ?? undefined}
      open={line.open}
      onToggle={(row) => {
        if (line.open) reset()
        line.onToggle(row)
      }}
    >
      {changed ? (
        <p role="status" className="t-row flex items-center gap-2.5">
          <CheckIcon /> Your email is changed.
        </p>
      ) : (
        <form
          className="bleed-x flex flex-col gap-0.5"
          onSubmit={(e) => {
            e.preventDefault()
            if (busy) return
            void (sentTo === null ? send() : confirm(sentTo))
          }}
        >
          {sentTo === null ? (
            <input
              type="email"
              aria-label="New email"
              placeholder="New email"
              autoComplete="email"
              value={next}
              disabled={busy}
              onChange={(e) => setNext(e.target.value)}
              className={fieldClass}
              style={{ minHeight: 60, paddingInline: 20 }}
            />
          ) : (
            <>
              <p className="t-body px-5 pb-3">We sent a code to {sentTo}.</p>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                aria-label="6-digit code from the new address"
                placeholder="6-digit code"
                autoComplete="one-time-code"
                value={code}
                disabled={busy}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                data-size="lg"
                className={fieldClass}
              />
            </>
          )}
          {error && <Problem>{error}</Problem>}
          <CtaButton type="submit" disabled={busy || (sentTo === null ? next.trim().length < 5 : code.length < 6)}>
            {busy ? 'One moment…' : sentTo === null ? 'Send a code there' : 'Change my email'}
          </CtaButton>
        </form>
      )}
    </SettingLine>
  )
}
