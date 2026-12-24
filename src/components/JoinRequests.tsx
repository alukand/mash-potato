import { useCallback, useEffect, useRef, useState } from 'react'
import { blockUserRpc, decideJoinRequest, fetchPendingJoinRequests } from '../lib/api'
import type { JoinRequest } from '../lib/api'
import { colorForUser } from '../lib/palette'
import { timeAgo } from '../lib/timeAgo'
import { Ask } from './Ask'
import { Avatar } from './avatars'
import { Action, CtaButton, Problem } from './ui'
import { saidWhy } from '../lib/saidWhy'

/** "Asked just now", "Asked 3h ago", "Asked on Oct 2". */
function askedWhen(iso: string): string {
  const ago = timeAgo(iso)
  if (ago === 'now') return 'Asked just now'
  return /^\d+[mhd]$/.test(ago) ? `Asked ${ago} ago` : `Asked on ${ago}`
}

/**
 * Who is at the door of a group that reviews who joins (20261002120000), for
 * its owner. Renders nothing while nobody is waiting.
 * Each request shows the question as it was asked beside the answer: reading
 * that is the reason to ask one at all.
 */
export function JoinRequests({
  groupId,
  onApproved,
  refreshTick,
}: {
  groupId: string
  /** Someone got in: the member list should refetch. */
  onApproved: () => void
  /** Bumped by the app on resume or a push tap: load again. */
  refreshTick?: number
}) {
  const [requests, setRequests] = useState<JoinRequest[] | null>(null)
  /** The load got no answer, which is not the same as nobody waiting. */
  const [loadFailed, setLoadFailed] = useState(false)
  // A Set, not one id: with two answers in flight, the first to finish must
  // not re-enable the row that is still waiting on its own.
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set())
  /** The request whose actions are showing the block confirm. */
  const [confirmBlock, setConfirmBlock] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    fetchPendingJoinRequests(groupId)
      .then((rows) => {
        setRequests(rows)
        setLoadFailed(false)
      })
      // Whatever is on screen stays: a failed reload is not an empty queue.
      .catch(() => setLoadFailed(true))
  }, [groupId])

  useEffect(() => {
    setRequests(null)
    load()
  }, [load])

  // Back from the background, or a push was tapped (someone asked to join):
  // load again. Not on mount, where the effect above already loads, and
  // without clearing the list first, so the queue does not blink.
  const seenTick = useRef(refreshTick)
  useEffect(() => {
    if (seenTick.current === refreshTick) return
    seenTick.current = refreshTick
    load()
  }, [refreshTick, load])

  async function decide(request: JoinRequest, approve: boolean, block = false) {
    if (busy.has(request.id)) return
    setBusy((prev) => new Set(prev).add(request.id))
    setError(null)
    try {
      await decideJoinRequest(request.id, approve)
      // Blocking also stops them asking again (request_to_join checks it).
      if (block) await blockUserRpc(request.userId)
      setRequests((prev) => prev?.filter((r) => r.id !== request.id) ?? prev)
      setConfirmBlock((id) => (id === request.id ? null : id))
      if (approve) onApproved()
    } catch (err) {
      setError(saidWhy(err, 'That did not go through. Try again.'))
      load()
    } finally {
      setBusy((prev) => {
        const next = new Set(prev)
        next.delete(request.id)
        return next
      })
    }
  }

  // Settings can say "2 people are waiting", so a queue that failed to load
  // has to say so here: rendering nothing would read as nobody waiting.
  if (!requests) {
    if (!loadFailed) return null
    return (
      <Problem
        className="bleed-x mt-4"
        onRetry={() => {
          setLoadFailed(false)
          load()
        }}
      >
        Could not load who is asking to join.
      </Problem>
    )
  }
  if (requests.length === 0) return null

  return (
    <section className="mp-rise pt-7">
      <h2 className="t-h2 break-words">
        {requests.length === 1 ? `${requests[0].displayName} wants to join` : `${requests.length} people want to join`}
      </h2>
      {error && <Problem className="bleed-x mt-3">{error}</Problem>}
      <ul className="mt-4 flex flex-col gap-7">
        {requests.map((r) => (
          <li key={r.id}>
            <div className="flex gap-3.5">
              <Avatar avatarKey={r.avatarKey} displayName={r.displayName} color={colorForUser(r.userId)} size={52} />
              <div className="min-w-0 flex-1 self-center">
                {requests.length > 1 && <h3 className="t-h3 break-words">{r.displayName}</h3>}
                <p className="t-small text-muted">{askedWhen(r.createdAt)}</p>
                {r.question && (
                  <>
                    <p className="t-body mt-2 break-words text-muted">{r.question}</p>
                    <p className="t-body mt-1 whitespace-pre-line break-words !font-bold">{r.answer}</p>
                  </>
                )}
              </div>
            </div>
            {/* Blocking cannot be taken back from this page, so it asks first,
                in place of the answers. */}
            {confirmBlock === r.id ? (
              <div className="pb-4 pt-4">
                <Ask
                  question={`Block ${r.displayName}?`}
                  note="This turns them down, and they cannot ask again."
                  yes="Decline and block"
                  no="Go back"
                  busy={busy.has(r.id)}
                  onYes={() => void decide(r, false, true)}
                  onNo={() => setConfirmBlock(null)}
                />
              </div>
            ) : (
              <>
                <div className="bleed-x mt-4 flex gap-0.5">
                  <CtaButton tone="quiet" disabled={busy.has(r.id)} onClick={() => void decide(r, true)} className="flex-[2]">
                    {busy.has(r.id) ? 'One moment…' : 'Let them in'}
                  </CtaButton>
                  <CtaButton tone="quiet" disabled={busy.has(r.id)} onClick={() => void decide(r, false)} className="flex-1">
                    Decline
                  </CtaButton>
                </div>
                <Action icon={null} disabled={busy.has(r.id)} onClick={() => setConfirmBlock(r.id)}>
                  Decline and block {r.displayName}
                </Action>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
