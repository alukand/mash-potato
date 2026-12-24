import { useEffect, useId, useRef, useState } from 'react'
import { browseOpenGroups, fetchTermsAccepted, joinOpenGroup, requestToJoin, withdrawJoinRequest } from '../lib/api'
import type { OpenGroup } from '../lib/api'
import { TASTE_MODES } from '../lib/rubricCatalog'
import { saidWhy } from '../lib/saidWhy'
import { HouseRulesSheet } from './HouseRulesSheet'
import { SearchBand } from './SearchBand'
import { CheckIcon, CtaButton, GroupMark, Problem, fieldClass } from './ui'

/** Groups anyone can find: join one, or ask its owner. Reads signed out too. */
export function OpenGroups({ userId, joinedIds = [], onJoined, onSignIn }: {
  userId: string | null
  joinedIds?: string[]
  onJoined?: (id: string) => Promise<void>
  onSignIn?: () => void
}) {
  const formId = useId()
  const [query, setQuery] = useState('')
  const [groups, setGroups] = useState<OpenGroup[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [joined, setJoined] = useState<string[]>([])
  // Approval groups: which card has its question open, and what changed here
  // since the list loaded (asked / withdrew), so the buttons agree at once.
  const [asking, setAsking] = useState<string | null>(null)
  const [answer, setAnswer] = useState('')
  const [asked, setAsked] = useState<string[]>([])
  const [withdrawn, setWithdrawn] = useState<string[]>([])
  /** The group being asked, while its asker reads the house rules. */
  const [rulesFor, setRulesFor] = useState<OpenGroup | null>(null)
  const inFlight = useRef(false)
  useEffect(() => {
    let stale = false
    // The last results stay up while the next search runs: blanking them to
    // "Finding groups…" on every keystroke made the whole list blink.
    setError(null)
    const timer = setTimeout(() => {
      browseOpenGroups(query, false).then((g) => !stale && setGroups(g)).catch(() => {
        if (stale) return
        // No answer: the old list must not pass for this search's results.
        setGroups(null)
        setError('Open groups could not load.')
      })
    }, query ? 300 : 0)
    return () => { stale = true; clearTimeout(timer) }
  }, [query, retry])

  async function act(g: OpenGroup, work: () => Promise<void>) {
    if (!userId) { onSignIn?.(); return }
    if (inFlight.current) return
    inFlight.current = true
    setBusy(g.id)
    setError(null)
    try { await work() }
    catch (err) { setError(saidWhy(err, `Could not reach ${g.name}. Try again.`)) }
    finally { inFlight.current = false; setBusy(null) }
  }

  const join = (g: OpenGroup) => act(g, async () => {
    await joinOpenGroup(g.id)
    await onJoined?.(g.id)
    setJoined((ids) => [...ids, g.id])
  })
  const ask = (g: OpenGroup, text: string) => act(g, async () => {
    await requestToJoin(g.id, text)
    setAsked((ids) => [...ids, g.id])
    setWithdrawn((ids) => ids.filter((id) => id !== g.id))
    setAsking(null)
    setAnswer('')
  })
  // Asking an owner is writing to them, so the server wants the house rules
  // agreed to first. They come up before the question does, not after an answer.
  async function startAsking(g: OpenGroup) {
    let agreed = false
    await act(g, async () => {
      agreed = userId !== null && (await fetchTermsAccepted(userId))
      if (!agreed) setRulesFor(g)
    })
    if (agreed) putQuestion(g)
  }
  function putQuestion(g: OpenGroup) {
    if (!g.joinQuestion) {
      void ask(g, '')
      return
    }
    setAsking(g.id)
    setAnswer('')
  }
  const withdraw = (g: OpenGroup) => act(g, async () => {
    await withdrawJoinRequest(g.id)
    setWithdrawn((ids) => [...ids, g.id])
    setAsked((ids) => ids.filter((id) => id !== g.id))
  })

  return (
    <div>
      <SearchBand value={query} onChange={setQuery} label="Search open groups" placeholder="Group name" />
      {error && (
        <Problem className="bleed-x mt-0.5" onRetry={groups === null ? () => setRetry((n) => n + 1) : undefined}>
          {error}
        </Problem>
      )}
      {groups === null ? (
        !error && (
          <p role="status" className="t-body mt-4 text-muted">
            Looking…
          </p>
        )
      ) : groups.length === 0 ? (
        <p className="t-body mt-4">No open group goes by that. Most groups are private, and their owner adds you by your name.</p>
      ) : (
        <ul className="bleed-x mt-3 flex flex-col gap-0.5">
          {groups.map((g) => {
            const isJoined = joinedIds.includes(g.id) || joined.includes(g.id) || g.myStatus === 'member'
            const approval = g.joinPolicy === 'approval'
            // a group that has since opened its door needs no answer from anyone
            const isPending =
              approval && !isJoined && (asked.includes(g.id) || (g.myStatus === 'pending' && !withdrawn.includes(g.id)))
            const answering = approval && asking === g.id && !isPending && !isJoined
            return (
              <li key={g.id} className="bg-surface">
                <div className="flex items-center gap-4 pr-5">
                  <GroupMark groupId={g.id} name={g.name} size={78} />
                  <div className="min-w-0 flex-1 py-3">
                    <h3 className="t-h3 break-words">{g.name}</h3>
                    <p className="t-small mt-1 text-muted">
                      {g.memberCount} {g.memberCount === 1 ? 'member' : 'members'}, {TASTE_MODES[g.tasteMode].plural}
                    </p>
                  </div>
                  {isJoined ? (
                    <span className="t-row flex shrink-0 items-center gap-2">
                      <CheckIcon /> In
                    </span>
                  ) : (
                    !isPending &&
                    !answering && (
                      <CtaButton
                        size="sm"
                        disabled={busy !== null}
                        onClick={() => {
                          if (!userId) onSignIn?.()
                          else void (approval ? startAsking(g) : join(g))
                        }}
                      >
                        {busy === g.id ? 'One moment…' : approval ? 'Ask to join' : 'Join'}
                      </CtaButton>
                    )
                  )}
                </div>
                {isPending && (
                  <div className="flex min-h-14 items-center justify-between gap-4 pl-5 pr-2">
                    <p className="t-body">You asked. The owner decides.</p>
                    <button type="button" disabled={busy !== null} onClick={() => void withdraw(g)} className="t-row min-h-11 shrink-0 px-3 active:opacity-60 disabled:opacity-60">
                      {busy === g.id ? 'One moment…' : 'Take it back'}
                    </button>
                  </div>
                )}
                {answering && (
                  <form
                    className="mp-rise px-5 pb-5 pt-2"
                    onSubmit={(e) => {
                      e.preventDefault()
                      void ask(g, answer)
                    }}
                  >
                    <label htmlFor={`${formId}-${g.id}`} className="t-row mb-2.5 block">
                      {g.joinQuestion}
                    </label>
                    <textarea
                      id={`${formId}-${g.id}`}
                      autoFocus
                      value={answer}
                      maxLength={500}
                      rows={3}
                      onChange={(e) => setAnswer(e.target.value)}
                      placeholder="Your answer. Only the owner reads it."
                      className={`${fieldClass} resize-none`}
                    />
                    <div className="mt-2.5 flex gap-0.5">
                      <CtaButton
                        size="sm"
                        tone="quiet"
                        onClick={() => {
                          setAsking(null)
                          setAnswer('')
                        }}
                      >
                        Cancel
                      </CtaButton>
                      <CtaButton size="sm" type="submit" disabled={busy !== null || answer.trim().length === 0}>
                        {busy === g.id ? 'Sending…' : 'Send it'}
                      </CtaButton>
                    </div>
                  </form>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {groups !== null && groups.length > 0 && (
        <p className="t-small mt-3 text-muted">
          Joining opens the group's chat and lists. Every score stays hidden from you until you have locked your own.
        </p>
      )}
      {rulesFor && (
        <HouseRulesSheet
          yes="Agree and ask"
          onAgreed={() => {
            setRulesFor(null)
            putQuestion(rulesFor)
          }}
          onClose={() => setRulesFor(null)}
        />
      )}
    </div>
  )
}
