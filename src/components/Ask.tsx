import { useEffect, useRef } from 'react'
import { useKeepPlace } from '../hooks/useKeepPlace'
import { CtaButton } from './ui'

/**
 * The second step of something that is hard to take back, in the place it was
 * asked for: what will happen, the band that does it, and the way out.
 */
export function Ask({
  question,
  note,
  yes,
  no,
  tone = 'danger',
  busy = false,
  busyLabel = 'One moment…',
  onYes,
  onNo,
}: {
  question: string
  note?: string
  /** Says what it does, never just "Yes". */
  yes: string
  no: string
  tone?: 'main' | 'quiet' | 'danger'
  busy?: boolean
  busyLabel?: string
  onYes: () => void
  onNo: () => void
}) {
  // Focus follows the question: the control that raised it is often gone by
  // now, which would leave a keyboard or a screen reader nowhere. The scroll
  // margin is the tab bar, which would otherwise cover the answers.
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = ref.current
    if (!box) return
    box.focus({ preventScroll: true })
    box.scrollIntoView({ block: 'nearest' })
  }, [])
  useKeepPlace(ref)
  return (
    <div ref={ref} tabIndex={-1} role="group" aria-label={question} className="mp-rise scroll-mb-24 scroll-mt-20">
      <p className="t-h3 break-words">{question}</p>
      {note && <p className="t-body mt-1.5 text-muted">{note}</p>}
      <div className="bleed-x mt-4 flex flex-col gap-0.5">
        <CtaButton tone={tone} disabled={busy} onClick={onYes}>
          {busy ? busyLabel : yes}
        </CtaButton>
        <CtaButton tone="quiet" disabled={busy} onClick={onNo}>
          {no}
        </CtaButton>
      </div>
    </div>
  )
}
