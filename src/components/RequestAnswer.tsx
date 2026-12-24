import { useState } from 'react'
import { Ask } from './Ask'
import { Action, CtaButton } from './ui'

/** What a message request is, said the same way wherever one turns up. */
export const REQUEST_NOTE = 'You share no group with them. Nothing you do here is sent to them unless you accept.'

/**
 * The answer to someone you share no group with: let them in, turn them away,
 * or block them. In the inbox, and in the chat itself, which is where their
 * notification opens. The last two cannot be taken back from here, so a first
 * tap only asks.
 */
export function RequestAnswer({
  name,
  busy,
  onAccept,
  onIgnore,
  onBlock,
}: {
  name: string
  busy: boolean
  onAccept: () => void
  onIgnore: () => void
  /** Left out when there is nobody to block. */
  onBlock?: () => void
}) {
  const [asking, setAsking] = useState<'ignore' | 'block' | null>(null)
  if (asking !== null) {
    const ignoring = asking === 'ignore'
    return (
      <Ask
        question={ignoring ? `Ignore ${name}?` : `Block and report ${name}?`}
        note={
          ignoring
            ? 'They are not told, and they cannot message you again.'
            : 'They cannot message you again, and what they wrote goes to review.'
        }
        yes={ignoring ? 'Ignore them' : 'Block and report'}
        no="Go back"
        tone={ignoring ? 'main' : 'danger'}
        busy={busy}
        onYes={() => {
          setAsking(null)
          if (ignoring) onIgnore()
          else onBlock?.()
        }}
        onNo={() => setAsking(null)}
      />
    )
  }
  return (
    <>
      <div className="bleed-x flex gap-0.5">
        <CtaButton tone="quiet" className="!bg-surface-2" disabled={busy} onClick={() => setAsking('ignore')}>
          Ignore
        </CtaButton>
        <CtaButton disabled={busy} onClick={onAccept}>
          {busy ? 'One moment…' : 'Accept'}
        </CtaButton>
      </div>
      {onBlock && (
        <Action disabled={busy} icon={null} onClick={() => setAsking('block')}>
          Block and report
        </Action>
      )}
    </>
  )
}
