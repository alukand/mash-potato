import { useCallback, useEffect, useRef, useState } from 'react'
import { blockUser, decideJoinRequest, fetchPendingJoinRequests } from '../lib/api'
import type { JoinRequest } from '../lib/api'
import { colorForUser } from '../lib/palette'
import { timeAgo } from '../lib/timeAgo'
import { Avatar } from './avatars'

/** "asked just now", "asked 3h ago", "asked on Oct 2". */
function askedWhen(iso: string): string {
  const ago = timeAgo(iso)
  if (ago === 'now') return 'asked just now'
  return /^\d+[mhd]$/.test(ago) ? `asked ${ago} ago` : `asked on ${ago}`
}

/**
 * The owner's queue for a group that reviews who joins (20261002120000).
 * Renders nothing while nobody is waiting, so it costs a quiet group nothing.
 * Each request shows the question as it was asked beside the answer: reading
 * that is the reason to ask one at all.
 */
export function JoinRequests({
  groupId,
  userId,
  onApproved,
  refreshTick,
}: {
  groupId: string
  userId: string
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
      if (block) await blockUser(userId, request.userId)
      setRequests((prev) => prev?.filter((r) => r.id !== request.id) ?? prev)
      setConfirmBlock((id) => (id === request.id ? null : id))
      if (approve) onApproved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not answer that request')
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
      <section className="mp-rise order-[-2] mb-6">
        <div role="alert" className="px-1 text-[13px] leading-snug text-coral">
          Could not load join requests.
          <button
            type="button"
            onClick={() => {
              setLoadFailed(false)
              load()
            }}
            className="min-h-11 px-3 underline"
          >
            Try again
          </button>
        </div>
      </section>
    )
  }
  if (requests.length === 0) return null

  return (
    <section className="mp-rise order-[-2] mb-6">
      <div className="mb-2.5 flex items-baseline justify-between px-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
          Asking to join
        </p>
        <span className="font-mono text-[10px] text-muted">{requests.length} waiting</span>
      </div>
      {error && (
        <p role="alert" className="mb-2 px-1 text-[13px] leading-snug text-coral">
          {error}
        </p>
      )}
      <div className="space-y-3">
        {requests.map((r) => (
          <article key={r.id} className="mp-card rounded-[22px] p-4">
            <div className="flex items-center gap-3">
              <Avatar
                avatarKey={r.avatarKey}
                displayName={r.displayName}
                color={colorForUser(r.userId)}
                size={36}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-semibold">{r.displayName}</p>
                <p className="font-mono text-[10px] text-muted">{askedWhen(r.createdAt)}</p>
              </div>
            </div>
            {r.question && (
              <div className="mt-3 rounded-2xl bg-surface-2 px-4 py-3">
                <p className="text-[12px] leading-snug text-muted">{r.question}</p>
                <p className="mt-1 whitespace-pre-line break-words text-[14px] leading-snug">
                  {r.answer}
                </p>
              </div>
            )}
            {/* Blocking cannot be taken back from this page, so it asks
                first, in place of the row's actions. */}
            {confirmBlock === r.id ? (
              <div className="mt-3 rounded-2xl border border-coral/30 bg-coral/5 p-3.5">
                <p className="text-[13px] leading-snug text-muted">
                  Block {r.displayName}? They cannot ask again.
                </p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    disabled={busy.has(r.id)}
                    onClick={() => setConfirmBlock(null)}
                    className="min-h-11 shrink-0 rounded-full border border-line px-4 text-[13px] font-semibold text-muted transition-colors hover:text-text disabled:opacity-60"
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    disabled={busy.has(r.id)}
                    onClick={() => void decide(r, false, true)}
                    className="min-h-11 flex-1 rounded-full bg-coral/90 px-3 text-[13px] font-bold text-bg transition-transform active:scale-[0.98] disabled:opacity-60"
                  >
                    {busy.has(r.id) ? 'Saving…' : 'Decline and block'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    disabled={busy.has(r.id)}
                    onClick={() => void decide(r, true)}
                    className="min-h-11 flex-1 rounded-full bg-teal px-4 text-[13px] font-semibold text-bg transition-transform active:scale-[0.98] disabled:opacity-60"
                  >
                    {busy.has(r.id) ? 'Saving…' : 'Approve'}
                  </button>
                  <button
                    type="button"
                    disabled={busy.has(r.id)}
                    onClick={() => void decide(r, false)}
                    className="min-h-11 flex-1 rounded-full border border-line px-4 text-[13px] font-semibold text-muted transition-colors hover:text-text disabled:opacity-60"
                  >
                    Decline
                  </button>
                </div>
                <button
                  type="button"
                  disabled={busy.has(r.id)}
                  onClick={() => setConfirmBlock(r.id)}
                  className="mt-1 min-h-11 w-full text-[12px] font-semibold text-muted transition-colors hover:text-coral disabled:opacity-60"
                >
                  Decline and block {r.displayName}
                </button>
              </>
            )}
          </article>
        ))}
      </div>
    </section>
  )
}
