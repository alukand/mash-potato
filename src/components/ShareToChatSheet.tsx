import { useEffect, useRef, useState } from 'react'
import { Sheet } from './Sheet'
import { fetchGroupmates, fetchInbox, fetchPeopleProfiles, sendMessage } from '../lib/api'
import type { GroupmateInfo, InboxEntry } from '../lib/api'
import { colorForGroup, colorForUser, initialOf } from '../lib/palette'
import { Avatar } from './avatars'
import { GroupMark } from './ui'

interface ShareToChatSheetProps {
  /** What is being sent, for the sheet's header. */
  label: string
  /**
   * Resolved only when a conversation is picked, so browsing the sheet never
   * writes a titles row for something you decide not to share.
   */
  resolveShare: () => Promise<{ shareTitleId?: string; sharePlaylistId?: string }>
  onClose: () => void
  /** Sent; the caller usually opens the thread. */
  onSent: (conversationId: string) => void
}

// Send a film, show, or playlist into a conversation as a card. Reuses the
// inbox, so the destinations are exactly the chats you already have.
export function ShareToChatSheet({
  label,
  resolveShare,
  onClose,
  onSent,
}: ShareToChatSheetProps) {
  const [entries, setEntries] = useState<InboxEntry[] | undefined>(undefined)
  const [people, setPeople] = useState<Map<string, GroupmateInfo>>(new Map())
  const [busyId, setBusyId] = useState<string | null>(null)
  // The chat a send just landed in: its row says so for a beat, then the
  // sheet closes through onSent.
  const [sentId, setSentId] = useState<string | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState('')
  // Bumped by "Try again" to run the load once more.
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchInbox(false), fetchGroupmates().catch(() => [])])
      .then(async ([inbox, mates]) => {
        // A pending request you received is not a place to share into.
        const accepted = inbox.filter((e) => e.requestState === 'accepted')
        const roster = new Map<string, GroupmateInfo>(mates.map((m) => [m.userId, m]))
        // An accepted chat can be with someone you share no group with, and
        // the groupmate roster cannot name them. Fill those in from
        // public_profile, as Messages does: a row sends on one tap, so it
        // has to say who it sends to.
        const strangers = accepted
          .filter((e) => e.kind === 'dm' && e.otherUserId && !roster.has(e.otherUserId))
          .map((e) => e.otherUserId as string)
        if (strangers.length > 0) {
          const extra = await fetchPeopleProfiles(strangers)
          for (const [id, p] of extra) {
            roster.set(id, {
              userId: id,
              displayName: p.displayName,
              avatarKey: p.avatarKey,
              sharedGroups: [],
            })
          }
        }
        if (cancelled) return
        setEntries(accepted)
        setPeople(roster)
      })
      .catch((err) => {
        // entries stays undefined: a load that failed is not an empty inbox.
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load your chats')
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  // The close timer must not outlive the sheet, and a send that lands after
  // the sheet was dismissed must not start one (it would close the next
  // sheet that opens).
  const gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
      if (closeTimer.current) clearTimeout(closeTimer.current)
    }
  }, [])

  function nameFor(e: InboxEntry): string {
    if (e.kind === 'dm') {
      return e.otherUserId ? (people.get(e.otherUserId)?.displayName ?? 'Someone') : 'Someone'
    }
    return e.title ?? 'Chat'
  }

  // A send that landed always ends in onSent, once: when the beat runs out,
  // or sooner if the sheet is dismissed first.
  function finish(conversationId: string) {
    if (closeTimer.current === null) return
    clearTimeout(closeTimer.current)
    closeTimer.current = null
    onSent(conversationId)
  }

  async function share(e: InboxEntry) {
    // One send per open sheet: every row is disabled while one is in flight
    // and after it lands, so a double tap cannot send the card twice.
    if (busyId !== null || sentId !== null) return
    setBusyId(e.conversationId)
    setError(null)
    try {
      const target = await resolveShare()
      await sendMessage(e.conversationId, { ...target, body: note.trim() })
      // Dismissed while it was sending: the message went, the sheet did too.
      if (gone.current) return
      setBusyId(null)
      setSentId(e.conversationId)
      // Long enough to read "Sent to {name}" before the sheet goes.
      closeTimer.current = setTimeout(() => finish(e.conversationId), 900)
    } catch (err) {
      if (gone.current) return
      setError(err instanceof Error ? err.message : 'Could not send that')
      setBusyId(null)
    }
  }

  return (
    <Sheet label="Send to a chat" onClose={sentId !== null ? () => finish(sentId) : onClose}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-[20px] font-semibold leading-tight">
            Send to a chat
          </h2>
          <p className="mt-0.5 truncate text-[13px] leading-snug text-muted">{label}</p>
        </div>
        <button
          type="button"
          data-sheet-close
          aria-label="Close"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line text-muted transition-colors hover:text-text active:bg-surface-2"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>

      <input
        type="text"
        value={note}
        maxLength={280}
        onChange={(e) => setNote(e.target.value)}
        aria-label="Say something with it"
        placeholder="Say something with it (optional)"
        className="mt-4 w-full rounded-xl border border-line bg-surface-2 px-3 py-2 text-[13px] text-text placeholder:text-muted/70 outline-none transition-colors focus:border-teal/60"
      />

      {error && (
        <p role="alert" className="mt-3 text-[13px] leading-snug text-coral">
          {error}
        </p>
      )}

      {entries === undefined ? (
        error ? (
          // A failed load is not "No chats yet": offer the load again.
          <button
            type="button"
            onClick={() => {
              setError(null)
              setAttempt((n) => n + 1)
            }}
            className="mt-3 min-h-11 rounded-full border border-line px-4 text-[13px] font-semibold text-muted transition-colors hover:border-teal/50 hover:text-text"
          >
            Try again
          </button>
        ) : (
          <p className="py-6 text-center text-[13px] text-muted">Loading your chats…</p>
        )
      ) : entries.length === 0 ? (
        <p className="py-6 text-[13px] leading-snug text-muted">
          No chats yet. Every group you are in has one, and you can message
          anyone you share a group with.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-line/50">
          {entries.map((e) => {
            const name = nameFor(e)
            const mark =
              e.kind === 'group' && e.groupId ? (
                <GroupMark groupId={e.groupId} name={name} size={34} />
              ) : e.kind === 'custom' ? (
                <span
                  aria-hidden
                  className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full font-display text-[14px] font-semibold text-bg"
                  style={{ backgroundColor: colorForGroup(e.conversationId) }}
                >
                  {initialOf(name)}
                </span>
              ) : (
                <Avatar
                  avatarKey={e.otherUserId ? (people.get(e.otherUserId)?.avatarKey ?? null) : null}
                  displayName={name}
                  color={colorForUser(e.otherUserId ?? e.conversationId)}
                  size={34}
                />
              )
            return (
              <li key={e.conversationId}>
                {sentId === e.conversationId ? (
                  // The send landed, so this row is the receipt and no longer
                  // a button: a disabled row dims, which would mute the
                  // confirmation, and a status inside a button is not read out.
                  <div className="flex w-full items-center gap-3 py-3">
                    {mark}
                    <span
                      role="status"
                      className="min-w-0 flex-1 truncate text-[15px] font-semibold text-teal"
                    >
                      Sent to {name}
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busyId !== null || sentId !== null}
                    onClick={() => void share(e)}
                    className="group flex w-full items-center gap-3 py-3 text-left transition-colors active:bg-surface-2 disabled:opacity-50"
                  >
                    {mark}
                    <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">
                      {name}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] uppercase tracking-wide text-teal">
                      {busyId === e.conversationId ? 'Sending…' : 'Send'}
                    </span>
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Sheet>
  )
}
