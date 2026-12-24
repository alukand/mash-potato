import { useLayoutEffect, useRef } from 'react'
import { CtaButton } from './ui'

/** Where a take is written: a field that grows with it, and the band that sends it. */
export function TakeField({
  value,
  onChange,
  label,
  placeholder,
  action,
  busy,
  autoFocus = false,
  onSubmit,
}: {
  value: string
  onChange: (next: string) => void
  /** Accessible name. */
  label: string
  placeholder: string
  /** Says who will read it. */
  action: string
  busy: boolean
  /** Only when a tap asked for this field. */
  autoFocus?: boolean
  onSubmit: () => void
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    // Measuring collapses it first, which could pull a long page up under you.
    const y = window.scrollY
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
    if (window.scrollY !== y) window.scrollTo(0, y)
  }, [value])
  return (
    <>
      <textarea
        ref={field}
        rows={2}
        maxLength={2000}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        placeholder={placeholder}
        className="mp-field resize-none overflow-hidden"
        style={{ padding: '18px 20px' }}
      />
      {/* no main band until there is something to send */}
      {value.trim().length > 0 && (
        <CtaButton disabled={busy} onClick={onSubmit}>
          {busy ? 'One moment…' : action}
        </CtaButton>
      )}
    </>
  )
}
