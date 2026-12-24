import { useState } from 'react'
import { Ask } from './Ask'
import { BLOCK_NOTE } from './ChatOptions'
import { Action, CtaButton, Problem } from './ui'

/**
 * The last thing on someone's page: stop hearing from them, or take that back.
 * Every name in the app opens the page, so this is where a block is looked for
 * when the message that earned it is not in front of you.
 */
export function BlockThem({
  name,
  blocked,
  onChange,
}: {
  name: string
  blocked: boolean
  /** Does it on the server, then says so here. Rejects when it did not happen. */
  onChange: (block: boolean) => Promise<void>
}) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function change(block: boolean) {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      await onChange(block)
      setAsking(false)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      {failed && <Problem className="bleed-x mb-4">That did not go through. Try again.</Problem>}
      {blocked ? (
        <div className="mp-rise">
          <h2 className="t-h3">You blocked {name}.</h2>
          <p className="t-body mt-1.5 text-muted">They cannot message you, and neither of you sees the other's takes or solo scores.</p>
          <CtaButton bleed tone="quiet" disabled={busy} onClick={() => void change(false)} className="mt-4">
            {busy ? 'One moment…' : `Unblock ${name}`}
          </CtaButton>
        </div>
      ) : asking ? (
        <Ask
          question={`Block ${name}?`}
          note={BLOCK_NOTE}
          yes="Block them"
          no="Go back"
          busy={busy}
          onYes={() => void change(true)}
          onNo={() => setAsking(false)}
        />
      ) : (
        <Action onClick={() => setAsking(true)}>Block {name}</Action>
      )}
    </section>
  )
}
