import { useEffect, useRef, useState } from 'react'
import { Sheet, SheetHead } from './Sheet'
import { fetchGroupmates, fetchInbox, fetchPeopleProfiles, fetchTermsAccepted, sendMessage } from '../lib/api'
import type { GroupmateInfo, InboxEntry } from '../lib/api'
import { colorForUser } from '../lib/palette'
import { Avatar } from './avatars'
import { HouseRulesSheet } from './HouseRulesSheet'
import { SuccessMark } from './Moments'
import { saidWhy } from '../lib/saidWhy'
import { CheckIcon, CtaButton, GroupMark, Problem, fieldClass } from './ui'

interface ShareToChatSheetProps {
  userId: string
  /** What is being sent, for the sheet's header. */
  label: string
  /**
   * Resolved only when it is sent, so browsing the sheet never writes a
   * titles row for something you decide not to share.
   */
  resolveShare: () => Promise<{ shareTitleId?: string; sharePlaylistId?: string }>
  onClose: () => void
  /** Sent; the caller usually opens the thread. */
  onSent: (conversationId: string) => void
}

/** Past this many chats, looking for a name beats scrolling for one. */
const SEARCH_FROM = 7

/** What `.mp-sheet` leaves under its last line. */
const FOOT = 'max(20px, env(safe-area-inset-bottom))'

/**
 * Send a film, a show or a list into a conversation as a card. It reuses the
 * inbox, so the places it can go are exactly the chats you already have.
 */
export function ShareToChatSheet({
  userId,
  label,
  resolveShare,
  onClose,
  onSent,
}: ShareToChatSheetProps) {
  const [entries, setEntries] = useState<InboxEntry[] | undefined>(undefined)
  const [loadFailed, setLoadFailed] = useState(false)
  const [people, setPeople] = useState<Map<string, GroupmateInfo>>(new Map())
  const [query, setQuery] = useState('')
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  // The chat a send just landed in: the sheet says so for a beat, then closes
  // through onSent.
  const [sentId, setSentId] = useState<string | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** The chat it was going to, while the house rules are up. */
  const [rulesFor, setRulesFor] = useState<InboxEntry | null>(null)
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
        // public_profile, as Messages does: the button says who it sends to.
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
      .catch(() => {
        // entries stays undefined: a load that failed is not an empty inbox.
        if (!cancelled) setLoadFailed(true)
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
    // One send per open sheet: nothing can be picked or sent while one is in
    // flight or after it lands, so a double tap cannot send the card twice.
    if (busyId !== null || sentId !== null) return
    setBusyId(e.conversationId)
    setError(null)
    try {
      // The server wants the house rules agreed to before a first message.
      if (!(await fetchTermsAccepted(userId))) {
        if (gone.current) return
        setRulesFor(e)
        setBusyId(null)
        return
      }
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
      setError(saidWhy(err, 'Could not send it. Check your connection and try again.'))
      setBusyId(null)
    }
  }

  const q = query.trim().toLowerCase()
  const shown = (entries ?? []).filter((e) => q === '' || nameFor(e).toLowerCase().includes(q))
  const picked = entries?.find((e) => e.conversationId === pickedId) ?? null

  return (
    <Sheet label="Send to a chat" onClose={sentId !== null ? () => finish(sentId) : onClose}>
      <SheetHead note={label}>Send it to a chat</SheetHead>

      {entries === undefined ? (
        loadFailed ? (
          // A failed load is not "No chats yet": offer the load again.
          <Problem
            className="bleed-x"
            onRetry={() => {
              setLoadFailed(false)
              setAttempt((n) => n + 1)
            }}
          >
            Could not load your chats.
          </Problem>
        ) : (
          <p role="status" className="t-body py-2 text-muted">
            Getting your chats…
          </p>
        )
      ) : entries.length === 0 ? (
        <p className="t-body text-muted">
          No chats yet. Every group you are in has one, and you can message anyone you share a group with.
        </p>
      ) : (
        <>
          {entries.length >= SEARCH_FROM && (
            <div className="bleed-x mb-3">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search your chats"
                aria-label="Search your chats"
                className={fieldClass}
                style={{ minHeight: 60, paddingInline: 20 }}
              />
            </div>
          )}
          <ul className="bleed-x flex flex-col gap-0.5">
            {shown.map((e) => {
              const name = nameFor(e)
              const on = e.conversationId === pickedId
              return (
                <li key={e.conversationId}>
                  <button
                    type="button"
                    aria-pressed={on}
                    disabled={busyId !== null || sentId !== null}
                    onClick={() => {
                      setPickedId(e.conversationId)
                      setError(null)
                    }}
                    className={`flex min-h-16 w-full items-center gap-4 px-5 py-2 text-left ${
                      on ? 'bg-surface-2' : 'bg-surface active:bg-surface-2'
                    }`}
                  >
                    {e.kind === 'dm' ? (
                      <Avatar
                        avatarKey={e.otherUserId ? (people.get(e.otherUserId)?.avatarKey ?? null) : null}
                        displayName={name}
                        color={colorForUser(e.otherUserId ?? e.conversationId)}
                        size={44}
                      />
                    ) : (
                      <GroupMark groupId={e.groupId ?? e.conversationId} name={name} size={44} />
                    )}
                    <span className="t-h3 min-w-0 flex-1 break-words">{name}</span>
                    {on && <CheckIcon size={24} />}
                  </button>
                </li>
              )
            })}
          </ul>
          {shown.length === 0 && <p className="t-body text-muted">No chat by that name.</p>}

          {/* Stays on the bottom of the sheet, however long the list is. */}
          {picked && (
            <div
              className="bleed-x mp-rise sticky bg-bg pt-5"
              // It takes over the sheet's own foot, so no row shows under it.
              style={{ bottom: `calc(${FOOT} * -1)`, marginBottom: `calc(${FOOT} * -1)`, paddingBottom: FOOT }}
            >
              {sentId !== null ? (
                <p role="status" className="t-h3 flex min-h-[60px] items-center gap-3 px-5">
                  <SuccessMark />
                  <span className="min-w-0 break-words">Sent to {nameFor(picked)}</span>
                </p>
              ) : (
                <>
                  <input
                    type="text"
                    value={note}
                    maxLength={280}
                    disabled={busyId !== null}
                    onChange={(e) => setNote(e.target.value)}
                    aria-label="Say something with it. Optional."
                    placeholder="Say something with it (optional)"
                    className={fieldClass}
                    style={{ minHeight: 60, paddingInline: 20 }}
                  />
                  {error && <Problem className="mt-0.5">{error}</Problem>}
                  <CtaButton arrow disabled={busyId !== null} onClick={() => void share(picked)} className="mt-0.5">
                    <span className="min-w-0 break-words">
                      {busyId !== null ? 'Sending…' : `Send to ${nameFor(picked)}`}
                    </span>
                  </CtaButton>
                </>
              )}
            </div>
          )}
        </>
      )}
      {rulesFor && (
        <HouseRulesSheet
          yes="Agree and send"
          onAgreed={() => {
            setRulesFor(null)
            void share(rulesFor)
          }}
          onClose={() => setRulesFor(null)}
        />
      )}
    </Sheet>
  )
}
