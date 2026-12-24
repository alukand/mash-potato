import { useRef, useState } from 'react'
import { requestPasswordReset, updateMyPassword, verifyCurrentPassword, verifyRecoveryCode } from '../lib/api'
import { SettingLine } from './SettingLine'
import type { LineState } from './SettingLine'
import { Action, CheckIcon, CtaButton, Problem, fieldClass } from './ui'
import { saidWhy } from '../lib/saidWhy'

const FIELD = { minHeight: 60, paddingInline: 20 }

/**
 * Two ways in: the password you have, or a code by email. An account made with
 * an email code has no password to type, and people forget the one they have.
 */
export function PasswordSetting({ getEmail, ...line }: LineState & { getEmail: () => Promise<string | null> }) {
  // The emailed-code way in. True once sent.
  const [codeSent, setCodeSent] = useState(false)
  // The emailed code passed its check. A code works once, so a retry after
  // the new password was refused must not send it again.
  const codeVerified = useRef(false)
  const [code, setCode] = useState('')
  const [sending, setSending] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [changed, setChanged] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Bumped whenever the line closes: see EmailSetting.
  const attempt = useRef(0)

  function reset() {
    attempt.current += 1
    setCodeSent(false)
    codeVerified.current = false
    setSending(false)
    setCode('')
    setError(null)
    setNotice(null)
    setChanged(false)
  }

  async function sendCode() {
    if (busy || sending) return
    const mine = attempt.current
    setSending(true)
    setError(null)
    setNotice(null)
    try {
      const email = await getEmail()
      if (mine !== attempt.current) return
      if (!email) {
        setError('Your email has not loaded yet. Try again.')
        return
      }
      await requestPasswordReset(email)
      if (mine !== attempt.current) return
      setNotice(codeSent ? 'A new code is on its way. Use the newest one.' : `We sent a code to ${email}.`)
      setCodeSent(true)
      codeVerified.current = false
      setCurrent('')
    } catch (err) {
      if (mine === attempt.current) setError(saidWhy(err, 'The code could not be sent. Try again.'))
    } finally {
      setSending(false)
    }
  }

  async function change() {
    if (busy || sending) return
    const mine = attempt.current
    // A failure after the line closed has nobody left to tell; a success still counts.
    const fail = (message: string) => {
      if (mine === attempt.current) setError(message)
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const email = await getEmail()
      if (!email) {
        fail('Your email has not loaded yet. Try again.')
        return
      }
      if (codeSent) {
        if (!codeVerified.current) {
          await verifyRecoveryCode(email, code.trim())
          codeVerified.current = true
        }
      } else {
        try {
          // Says "incorrect" only for a refused password; a dropped
          // connection gets its own message (see api.ts).
          await verifyCurrentPassword(email, current)
        } catch (err) {
          fail(saidWhy(err, 'Your password could not be checked. Try again.'))
          return
        }
      }
      await updateMyPassword(next)
      setCodeSent(false)
      codeVerified.current = false
      setCode('')
      setCurrent('')
      setNext('')
      setNotice('Your password is changed. Nobody was signed out.')
      setChanged(true)
    } catch (err) {
      fail(saidWhy(err, 'Your password did not change. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingLine
      name="Password"
      open={line.open}
      onToggle={(row) => {
        if (line.open) reset()
        line.onToggle(row)
      }}
    >
      {notice && !error && (
        <p role="status" className={`t-row flex items-center gap-2.5 ${changed ? '' : 'mb-4'}`}>
          <CheckIcon /> {notice}
        </p>
      )}
      {!changed && (
        <>
          <form
            className="bleed-x flex flex-col gap-0.5"
            onSubmit={(e) => {
              e.preventDefault()
              void change()
            }}
          >
            {codeSent ? (
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                aria-label="Your reset code"
                placeholder="6-digit code"
                autoComplete="one-time-code"
                value={code}
                disabled={busy}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                data-size="lg"
                className={fieldClass}
              />
            ) : (
              <input
                type="password"
                aria-label="Current password"
                placeholder="The one you have now"
                autoComplete="current-password"
                value={current}
                disabled={busy}
                onChange={(e) => setCurrent(e.target.value)}
                className={fieldClass}
                style={FIELD}
              />
            )}
            <input
              type="password"
              aria-label="New password"
              placeholder="A new one, 8 characters or more"
              autoComplete="new-password"
              value={next}
              disabled={busy}
              onChange={(e) => setNext(e.target.value)}
              className={fieldClass}
              style={FIELD}
            />
            {error && <Problem>{error}</Problem>}
            <CtaButton type="submit" disabled={busy || sending || next.length < 8 || (codeSent ? code.length < 6 : current.length === 0)}>
              {busy ? 'One moment…' : 'Change my password'}
            </CtaButton>
          </form>
          <Action disabled={busy || sending} onClick={() => void sendCode()} className="mt-1">
            {sending ? 'Sending…' : codeSent ? 'Send the code again' : 'Never had one, or forgot it? Email me a code'}
          </Action>
        </>
      )}
    </SettingLine>
  )
}
