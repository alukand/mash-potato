import { useState } from 'react'
import { acceptDiscussionTerms } from '../lib/api'
import { CtaButton, Problem } from './ui'
import { Sheet, SheetHead } from './Sheet'
import { saidWhy } from '../lib/saidWhy'

// The house rules, asked for UP FRONT before someone's first words in a round
// game (guideline 1.2: a zero-tolerance agreement before posting). One
// acceptance covers every place people write, comments and messages too.
export function HouseRulesSheet({
  yes = 'Agree and post',
  onAgreed,
  onClose,
}: {
  /** The button that agrees, and what happens then. */
  yes?: string
  /** Called once the agreement is saved; the caller then posts. */
  onAgreed: () => void
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function agree() {
    setBusy(true)
    setError(null)
    try {
      await acceptDiscussionTerms()
      onAgreed()
    } catch (err) {
      setError(saidWhy(err, 'That did not save. Try again.'))
      setBusy(false)
    }
  }

  return (
    <Sheet label="House rules" onClose={onClose}>
      <SheetHead>House rules</SheetHead>
      <p className="t-body">
        Talk movies, not people. There is zero tolerance for objectionable content or abusive
        behavior here: hateful, harassing, or explicit posts get removed, and accounts that
        post them get ejected. You can report any take and block any user.
      </p>
      {error && <Problem className="bleed-x mt-4">{error}</Problem>}
      <CtaButton bleed disabled={busy} onClick={() => void agree()} className="mt-6">
        {busy ? 'One moment…' : yes}
      </CtaButton>
      <button type="button" data-sheet-close className="mp-act">
        Not now
      </button>
    </Sheet>
  )
}
