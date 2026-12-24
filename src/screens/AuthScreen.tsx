import { useEffect, useRef, useState } from 'react'
import type { ComponentProps, FormEvent } from 'react'
import { requestPasswordReset, requestSignInCode, resetPasswordWithCode, signIn, verifySignInCode } from '../lib/api'
import { getAuthLinkError } from '../lib/authLinks'
import { Mascot } from '../components/Mascot'
import { StatusStrip } from '../components/StatusStrip'
import { TermsGate, TermsLinks } from '../components/TermsGate'
import { Action, BackButton, CtaButton, Problem } from '../components/ui'

// Guideline 1.2: the terms + zero-tolerance agreement must be shown BEFORE
// registering or logging in. Remembered per device so it is a one-time step,
// and re-affirmed by the line under the CTA on every visit.
const TERMS_KEY = 'mp.termsAgreed'

function readTermsAgreed(): boolean {
  try {
    return localStorage.getItem(TERMS_KEY) === '1'
  } catch {
    return false
  }
}

function storeTermsAgreed() {
  try {
    localStorage.setItem(TERMS_KEY, '1')
  } catch {
    // private mode: the gate simply shows again next launch
  }
}

type Mode = 'email' | 'password' | 'forgot'

/** The server's own words, except where only an engineer would use them. */
function plainly(err: unknown, otherwise: string): string {
  const said = err instanceof Error ? err.message : ''
  if (said === 'Invalid login credentials') return 'That email and password do not match.'
  if (/^(failed to fetch|load failed|networkerror)/i.test(said)) return 'No answer from the server. Check your connection and try again.'
  return said || otherwise
}

interface AuthScreenProps {
  onBack?: () => void
}

export function AuthScreen({ onBack }: AuthScreenProps = {}) {
  const [termsAgreed, setTermsAgreed] = useState(readTermsAgreed)
  const [mode, setMode] = useState<Mode>('email')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  // Which action is in flight. Resend has its own busy label, so the main
  // button never claims a sign-in while an email is only being sent again.
  const [action, setAction] = useState<'submit' | 'resend' | null>(null)
  const busy = action !== null
  const inFlight = useRef(false)
  const [resendIn, setResendIn] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(getAuthLinkError)

  useEffect(() => {
    const onError = () => setError(getAuthLinkError())
    window.addEventListener('mp:auth-link-error', onError)
    return () => window.removeEventListener('mp:auth-link-error', onError)
  }, [])

  useEffect(() => {
    if (resendIn <= 0) return
    const timer = window.setTimeout(() => setResendIn((n) => Math.max(0, n - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [resendIn])

  function switchMode(next: Mode) {
    if (inFlight.current) return
    setMode(next)
    setSent(false)
    setCode('')
    setPassword('')
    setNotice(null)
    setError(null)
    window.scrollTo(0, 0)
  }

  async function sendEmail() {
    if (mode === 'forgot') await requestPasswordReset(email.trim())
    else await requestSignInCode(email.trim())
    setSent(true)
    setResendIn(60)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (inFlight.current) return
    inFlight.current = true
    setAction('submit')
    setError(null)
    setNotice(null)
    try {
      if (mode === 'password') await signIn(email.trim(), password)
      else if (!sent) await sendEmail()
      else if (mode === 'forgot') await resetPasswordWithCode(email.trim(), code.trim(), password)
      else await verifySignInCode(email.trim(), code.trim())
    } catch (err) {
      setError(plainly(err, 'Please try again.'))
    } finally {
      inFlight.current = false
      setAction(null)
    }
  }

  async function resend() {
    if (inFlight.current || resendIn > 0) return
    inFlight.current = true
    setAction('resend')
    setError(null)
    setNotice(null)
    try {
      await sendEmail()
      setNotice('A fresh email is on its way. Use the newest one.')
    } catch (err) {
      setError(plainly(err, 'Could not resend. Please try again.'))
    } finally {
      inFlight.current = false
      setAction(null)
    }
  }

  if (!termsAgreed) {
    return (
      <TermsGate
        onBack={onBack}
        onAgree={() => {
          storeTermsAgreed()
          setTermsAgreed(true)
          window.scrollTo(0, 0)
        }}
      />
    )
  }

  const heading =
    mode === 'password'
      ? 'Welcome back.'
      : mode === 'forgot'
        ? sent
          ? 'Pick a new password.'
          : 'Reset your password.'
        : sent
          ? 'Check your email.'
          : 'What is your email?'
  const label =
    action === 'submit'
      ? sent || mode === 'password'
        ? 'Signing in…'
        : 'Sending…'
      : mode === 'password'
        ? 'Sign in'
        : mode === 'forgot'
          ? sent
            ? 'Set new password'
            : 'Send reset code'
          : sent
            ? 'Sign in with this code'
            : 'Email me a sign-in link'
  const help = sent
    ? 'Can’t find the email? Check your spam folder.'
    : mode === 'email'
      ? 'The link signs you in. If you are new, it makes your account too. No password to remember.'
      : mode === 'forgot'
        ? 'We will email you a code to set a new one.'
        : null

  return (
    <div className="min-h-dvh">
      <StatusStrip />
      <main className="mp-column mx-auto w-full max-w-[480px] px-5 pb-16">
        <header className="pt-safe">
          <div className="min-h-11">{onBack && <BackButton onClick={onBack} />}</div>
          <div className="flex items-end justify-between gap-2">
            <h1 key={heading} className="t-h1 mp-rise min-w-0 pb-6 pt-2" style={{ fontSize: 'clamp(42px, 13.3vw, 52px)' }}>
              {heading}
            </h1>
            {/* he stands on the first thing there is to fill in */}
            <Mascot flip className="relative z-10 -mb-2.5 -mr-3 w-[clamp(118px,38.5vw,150px)] shrink-0" />
          </div>
        </header>
        <form onSubmit={submit}>
          <fieldset disabled={busy} className="bleed-x flex min-w-0 flex-col gap-0.5">
            {sent && (
              <p className="t-body bg-surface px-5 py-4">
                {mode === 'email' ? (
                  <>
                    We sent a sign-in link to <strong className="break-all font-bold">{email.trim()}</strong>. Open it on
                    this device, or type the 6-digit code.
                  </>
                ) : (
                  <>
                    We sent a code to <strong className="break-all font-bold">{email.trim()}</strong>.
                  </>
                )}
              </p>
            )}
            {!sent && (
              <Field
                label="Email address"
                type="email"
                required
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            )}
            {sent && (
              <Field
                label="Your code"
                digits
                type="text"
                required
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
              />
            )}
            {(mode === 'password' || (mode === 'forgot' && sent)) && (
              <Field
                label={mode === 'password' ? 'Password' : 'New password'}
                type="password"
                required
                minLength={mode === 'forgot' ? 8 : 6}
                autoComplete={mode === 'forgot' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'forgot' ? 'At least 8 characters' : 'Your password'}
              />
            )}
            {error && <Problem>{error}</Problem>}
            <CtaButton type="submit" disabled={busy}>
              {label}
            </CtaButton>
          </fieldset>
        </form>

        {notice && !error && (
          <p role="status" className="t-body mt-5">
            {notice}
          </p>
        )}
        {help && <p className="t-body mt-5">{help}</p>}
        <p className="t-small mt-3 text-muted">
          By continuing you agree to the <TermsLinks />, including zero tolerance for objectionable content or abusive
          users.
        </p>

        <div className="mt-6">
          {sent ? (
            <>
              <Action disabled={busy || resendIn > 0} icon={null} onClick={() => void resend()}>
                {action === 'resend' ? 'Sending…' : resendIn > 0 ? `Resend email in ${resendIn}s` : 'Resend email'}
              </Action>
              <Action disabled={busy} onClick={() => switchMode(mode)}>
                Use a different email
              </Action>
            </>
          ) : (
            <Action disabled={busy} onClick={() => switchMode(mode === 'email' ? 'password' : 'email')}>
              {mode === 'email' ? 'Sign in with a password instead' : 'Sign in with an email link instead'}
            </Action>
          )}
          {mode === 'password' && (
            <Action disabled={busy} onClick={() => switchMode('forgot')}>
              Forgot your password?
            </Action>
          )}
          {/* in words as well as an arrow: an account is never the only way on */}
          {onBack && <Action onClick={onBack}>Keep browsing</Action>}
        </div>
      </main>
    </div>
  )
}

/**
 * One thing to fill in, as a band: what it is stays above what you typed.
 * `digits` sets a code large enough to check against the email at a glance.
 */
function Field({ label, digits = false, ...input }: { label: string; digits?: boolean } & Omit<ComponentProps<'input'>, 'className'>) {
  return (
    <label className="block bg-surface px-5 pb-3.5 pt-3 focus-within:[box-shadow:inset_0_0_0_3px_var(--color-text)]">
      <span className="t-small block text-muted">{label}</span>
      <input
        {...input}
        // important, because fields are held to 16px on touch screens (index.css)
        className={`mt-1 block w-full min-w-0 bg-transparent font-extrabold [font-stretch:80%] !outline-none ${
          digits
            ? '!text-[60px] leading-none tracking-[.06em] placeholder:text-surface-2'
            : 'h-9 !text-[25px] placeholder:text-muted'
        }`}
      />
    </label>
  )
}
