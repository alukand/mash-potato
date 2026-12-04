import { useCallback, useEffect, useRef, useState } from 'react'
import {
  acceptDmRequest,
  blockUserRpc,
  declineDmRequest,
  fetchGroupmates,
  fetchInbox,
  fetchPeopleProfiles,
  onInboxChange,
  searchMessages,
  startDm,
} from '../lib/api'
import type { GroupmateInfo, InboxEntry, MessageHit } from '../lib/api'
import { colorForUser, colorForGroup } from '../lib/palette'
import { Avatar } from '../components/avatars'
import { GroupMark, UnreadBadge } from '../components/ui'

interface MessagesScreenProps {
  userId: string
  /** Display names for the people in your DMs (groupmates, mostly). */
  onOpenThread: (conversationId: string) => void
  onBack: () => void
}

/** "9:41" today, "Tue" this week, else "12 Jul". */
function whenLabel(iso: string): string {
  const d = new Date(iso)
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  if (sameDay) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  const days = (now.getTime() - d.getTime()) / 86400000
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'short' })
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

// The message centre: pending requests first (they need an answer), then every
// conversation by recent activity. A DM's name comes from the groupmate
// roster; a group chat or custom chat carries its own title.
export function MessagesScreen({ userId, onOpenThread, onBack }: MessagesScreenProps) {
  const [entries, setEntries] = useState<InboxEntry[] | undefined>(undefined)
  const [people, setPeople] = useState<Map<string, GroupmateInfo>>(new Map())
  const [error, setError] = useState<string | null>(null)
  /** Rows with a call in flight. A set, because two can be answered at once. */
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set())
  const [composing, setComposing] = useState(false)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<MessageHit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  /** The request row showing its coral confirm, and for which action. */
  const [confirming, setConfirming] = useState<{
    id: string
    kind: 'ignore' | 'block'
  } | null>(null)
  /** undefined = not fetched yet; null = the fetch failed. */
  const [archived, setArchived] = useState<InboxEntry[] | null | undefined>(undefined)
  const [archivedOpen, setArchivedOpen] = useState(false)
  // A ref as well, so load() can read it without being rebuilt, which would
  // resubscribe the realtime channel on every toggle.
  const archivedOpenRef = useRef(false)
  const loadSeq = useRef(0)

  const load = useCallback(async () => {
    // A slow reload must not land on top of a newer one.
    const seq = ++loadSeq.current
    try {
      const [inbox, mates, shelved] = await Promise.all([
        fetchInbox(false),
        fetchGroupmates(),
        // Archived chats are fetched only once their disclosure is open.
        archivedOpenRef.current ? fetchInbox(true).catch(() => null) : undefined,
      ])
      if (seq !== loadSeq.current) return
      const roster = new Map(mates.map((m) => [m.userId, m]))
      // A message request comes from someone you share no group with, so the
      // groupmate roster cannot name them. Fill those in from public_profile,
      // or the request reads "Someone" and cannot be judged.
      const strangers = [...inbox, ...(shelved ?? [])]
        .filter((e) => e.kind === 'dm' && e.otherUserId && !roster.has(e.otherUserId))
        .map((e) => e.otherUserId as string)
      if (strangers.length > 0) {
        const extra = await fetchPeopleProfiles(strangers)
        if (seq !== loadSeq.current) return
        for (const [id, p] of extra) {
          roster.set(id, {
            userId: id,
            displayName: p.displayName,
            avatarKey: p.avatarKey,
            sharedGroups: [],
          })
        }
      }
      setEntries(inbox)
      if (shelved !== undefined) setArchived(shelved)
      setPeople(roster)
      setError(null)
    } catch (err) {
      if (seq !== loadSeq.current) return
      setError(err instanceof Error ? err.message : 'Could not load your messages')
      // Do not leave an open disclosure on "Loading…".
      if (archivedOpenRef.current) setArchived((a) => a ?? null)
    }
  }, [])

  useEffect(() => {
    void load()
    return onInboxChange(() => void load())
  }, [load])

  // Debounced full-text search. RLS decides what is findable, not the RPC:
  // search_my_messages is SECURITY INVOKER precisely so it can never drift
  // from messages_select_member.
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) {
      setHits(null)
      setSearching(false)
      setSearchError(null)
      return
    }
    setSearching(true)
    let cancelled = false
    const id = setTimeout(() => {
      searchMessages(q, 40)
        .then((rows) => {
          if (cancelled) return
          setHits(rows)
          setSearchError(null)
        })
        .catch((err: unknown) => {
          if (cancelled) return
          // Its own line: an empty list here would read as "nothing matches".
          setHits(null)
          setSearchError(err instanceof Error ? err.message : 'Could not search your messages')
        })
        .finally(() => !cancelled && setSearching(false))
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(id)
    }
  }, [query])

  function nameFor(e: InboxEntry): string {
    if (e.kind === 'dm') {
      return e.otherUserId ? (people.get(e.otherUserId)?.displayName ?? 'Someone') : 'Someone'
    }
    return e.title ?? 'Chat'
  }

  function markBusy(id: string, on: boolean) {
    setBusyIds((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  async function answer(e: InboxEntry, accept: boolean) {
    markBusy(e.conversationId, true)
    setError(null)
    try {
      if (accept) {
        await acceptDmRequest(e.conversationId)
        onOpenThread(e.conversationId)
      } else {
        await declineDmRequest(e.conversationId)
      }
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not answer that request')
    } finally {
      markBusy(e.conversationId, false)
    }
  }

  // A request can be refused without being accepted first. The same call as
  // the thread's block: passing the conversation files a report for their
  // latest message, so the block reaches moderation (guideline 1.2).
  async function blockAndReport(e: InboxEntry) {
    const other = e.otherUserId
    if (!other) return
    markBusy(e.conversationId, true)
    setError(null)
    try {
      await blockUserRpc(other, e.conversationId)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not block them')
    } finally {
      markBusy(e.conversationId, false)
    }
  }

  async function openDm(other: GroupmateInfo) {
    markBusy(other.userId, true)
    setError(null)
    try {
      const id = await startDm(other.userId)
      setComposing(false)
      onOpenThread(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open that chat')
    } finally {
      markBusy(other.userId, false)
    }
  }

  function toggleArchived() {
    const open = !archivedOpen
    archivedOpenRef.current = open
    setArchivedOpen(open)
    if (open) void load()
  }

  // Requests need an answer, so they sit above the ordinary list. Only ones
  // sent TO you: your own unanswered request is just a quiet thread.
  const requests = (entries ?? []).filter(
    (e) => e.requestState === 'pending' && e.requestedBy !== userId,
  )
  const threads = (entries ?? []).filter(
    (e) => !(e.requestState === 'pending' && e.requestedBy !== userId),
  )
  // The search has the screen from the first keystroke that counts, not only
  // once results exist, so "Searching…" shows for the first search too.
  const searchOpen = searching || hits !== null || searchError !== null

  // One conversation row, shared by the inbox and the archived list.
  const threadRow = (e: InboxEntry) => {
    const name = nameFor(e)
    const mine = e.lastSenderId === userId
    return (
      <button
        key={e.conversationId}
        type="button"
        onClick={() => onOpenThread(e.conversationId)}
        className="group flex w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-surface-2"
      >
        {e.kind === 'group' && e.groupId ? (
          <GroupMark groupId={e.groupId} name={name} size={36} />
        ) : e.kind === 'custom' ? (
          <span
            aria-hidden
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full font-display text-[15px] font-semibold text-bg"
            style={{ backgroundColor: colorForGroup(e.conversationId) }}
          >
            {name.charAt(0).toUpperCase()}
          </span>
        ) : (
          <Avatar
            avatarKey={e.otherUserId ? (people.get(e.otherUserId)?.avatarKey ?? null) : null}
            displayName={name}
            color={colorForUser(e.otherUserId ?? e.conversationId)}
            size={36}
          />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 truncate text-[14px] font-medium">{name}</span>
            <span className="shrink-0 font-mono text-[10px] text-muted">
              {whenLabel(e.lastMessageAt)}
            </span>
          </span>
          <span className="mt-0.5 flex items-center justify-between gap-2">
            <span
              className={`min-w-0 truncate text-[13px] leading-snug ${
                e.unreadCount > 0 ? 'text-text' : 'text-muted'
              }`}
            >
              {e.lastMessageKind === 'title'
                ? `${mine ? 'You shared' : 'Shared'} ${e.lastMessagePreview}`
                : e.lastMessageKind === 'playlist'
                  ? `${mine ? 'You shared' : 'Shared'} ${e.lastMessagePreview}`
                  : e.lastMessagePreview || 'No messages yet'}
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              {e.muted && (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="text-muted" aria-label="Muted">
                  <path d="M3 3l18 18M18 8a6 6 0 0 0-9-5M6 9v3l-2 3h11" />
                </svg>
              )}
              <UnreadBadge count={e.unreadCount} />
            </span>
          </span>
        </span>
      </button>
    )
  }

  return (
    <div className="px-5 pt-safe">
      <header className="mp-rise mb-5 flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="grid h-11 w-11 place-items-center rounded-full border border-line/60 text-text transition-colors hover:text-teal active:bg-surface-2"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="m15 5-7 7 7 7" />
          </svg>
        </button>
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
          Messages
        </p>
        <button
          type="button"
          onClick={() => setComposing((v) => !v)}
          aria-expanded={composing}
          className={`rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] transition-colors ${
            composing
              ? 'border-teal/40 bg-teal/10 text-teal'
              : 'border-line bg-surface-2 text-muted hover:border-teal/50 hover:text-text'
          }`}
        >
          {composing ? 'Close' : 'New'}
        </button>
      </header>

      {/* The first load's error is shown with its retry, where the list goes. */}
      {error && entries !== undefined && (
        <p role="alert" className="mp-rise mb-3 text-[13px] leading-snug text-coral">
          {error}
        </p>
      )}

      {/* ---- search everything you can see ---- */}
      <div className="mp-rise mb-4">
        <input
          type="text"
          value={query}
          maxLength={100}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search your messages"
          placeholder="Search your messages…"
          className="w-full rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-[13px] text-text placeholder:text-muted/70 outline-none transition-colors focus:border-teal/60"
        />
      </div>

      {searchOpen && (
        <section className="mp-rise mb-6">
          <div className="mb-2 flex items-baseline justify-between px-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
              Results{' '}
              {hits !== null && (
                <span className="tabular ml-1 font-mono text-[10px]">{hits.length}</span>
              )}
            </p>
            {/* The negative margin keeps the row's height: only the tap
                target grows. */}
            <button
              type="button"
              onClick={() => setQuery('')}
              className="-my-3 min-h-11 min-w-11 px-2 font-mono text-[10px] uppercase tracking-wide text-muted hover:text-text"
            >
              Clear
            </button>
          </div>
          {searching ? (
            <p className="px-1 text-[13px] text-muted">Searching…</p>
          ) : searchError !== null ? (
            <p role="alert" className="px-1 text-[13px] leading-snug text-coral">
              {searchError}
            </p>
          ) : hits === null || hits.length === 0 ? (
            <p className="px-1 text-[13px] leading-snug text-muted">
              Nothing matches “{query.trim()}”.
            </p>
          ) : (
            <div className="mp-card divide-y divide-line/50 overflow-hidden rounded-[22px]">
              {hits.map((h) => {
                const conv = [...(entries ?? []), ...(archived ?? [])].find(
                  (e) => e.conversationId === h.conversationId,
                )
                return (
                  <button
                    key={h.messageId}
                    type="button"
                    onClick={() => onOpenThread(h.conversationId)}
                    className="group flex w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-surface-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] leading-snug">{h.body}</span>
                      <span className="mt-0.5 block truncate font-mono text-[10px] text-muted">
                        {conv ? nameFor(conv) : 'a chat'}, {whenLabel(h.createdAt)}
                      </span>
                    </span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-muted/60" aria-hidden>
                      <path d="m9 5 7 7-7 7" />
                    </svg>
                  </button>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* ---- start something new ---- */}
      {composing && !searchOpen && (
        <section className="mp-rise mb-6">
          <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            Message someone
          </p>
          {people.size === 0 ? (
            <p className="px-1 text-[13px] leading-snug text-muted">
              Nobody to message yet. People you share a group with show up here.
            </p>
          ) : (
            <div className="mp-card divide-y divide-line/50 overflow-hidden rounded-[22px]">
              {[...people.values()].map((p) => (
                <button
                  key={p.userId}
                  type="button"
                  disabled={busyIds.has(p.userId)}
                  onClick={() => void openDm(p)}
                  className="group flex w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-surface-2 disabled:opacity-50"
                >
                  <Avatar
                    avatarKey={p.avatarKey}
                    displayName={p.displayName}
                    color={colorForUser(p.userId)}
                    size={36}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium">
                      {p.displayName}
                    </span>
                    <span className="block truncate font-mono text-[10px] text-muted">
                      {p.sharedGroups.join(', ')}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ---- requests: someone you do not share a group with ---- */}
      {requests.length > 0 && !searchOpen && (
        <section className="mp-rise mb-6">
          <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            Requests <span className="tabular ml-1 font-mono text-[10px]">{requests.length}</span>
          </p>
          <div className="mp-card divide-y divide-line/50 overflow-hidden rounded-[22px]">
            {requests.map((e) => {
              const other = e.otherUserId
              const busy = busyIds.has(e.conversationId)
              const step = confirming?.id === e.conversationId ? confirming.kind : null
              return (
                <div key={e.conversationId} className="px-4 py-3">
                  <div className="flex items-start gap-3">
                    <Avatar
                      avatarKey={other ? (people.get(other)?.avatarKey ?? null) : null}
                      displayName={nameFor(e)}
                      color={colorForUser(other ?? e.conversationId)}
                      size={36}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium">{nameFor(e)}</p>
                      {/* Three lines, not one: a first message has to be
                          readable before it is answered. */}
                      <p className="line-clamp-3 break-words text-[13px] leading-snug text-muted">
                        {e.lastMessagePreview || 'wants to message you'}
                      </p>
                    </div>
                  </div>
                  {step === null ? (
                    <>
                      <div className="mt-2.5 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirming({ id: e.conversationId, kind: 'ignore' })}
                          className="min-h-11 flex-1 rounded-full border border-line py-2 text-[12px] font-semibold text-muted transition-colors hover:text-text disabled:opacity-50"
                        >
                          Ignore
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void answer(e, true)}
                          className="min-h-11 flex-1 rounded-full border border-teal/40 bg-teal/10 py-2 text-[12px] font-semibold text-teal transition-colors hover:bg-teal/20 disabled:opacity-50"
                        >
                          Accept
                        </button>
                      </div>
                      {other && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirming({ id: e.conversationId, kind: 'block' })}
                          className="mt-1 min-h-11 w-full text-[12px] font-semibold text-coral disabled:opacity-50"
                        >
                          Block and report
                        </button>
                      )}
                    </>
                  ) : (
                    // Neither can be taken back from here, so the first tap
                    // only arms it.
                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirming(null)}
                        className="min-h-11 flex-1 rounded-full border border-line py-2 text-[12px] font-semibold text-muted transition-colors hover:text-text"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setConfirming(null)
                          if (step === 'ignore') void answer(e, false)
                          else void blockAndReport(e)
                        }}
                        className="min-h-11 flex-1 rounded-full bg-coral/90 py-2 text-[12px] font-bold text-bg disabled:opacity-50"
                      >
                        {step === 'ignore' ? 'Ignore' : 'Block and report'}
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          {/* Honest about what Ignore does: it is silent on their end. */}
          <p className="mt-2 px-2 text-[12px] leading-snug text-muted">
            Ignoring is quiet. They are not told, and they cannot message you again.
          </p>
        </section>
      )}

      {/* ---- the conversations ---- */}
      {searchOpen ? null : entries === undefined ? (
        error ? (
          // A failed first load used to sit on "Loading…" for good.
          <div className="mp-rise py-10 text-center">
            <p role="alert" className="text-[13px] leading-snug text-coral">
              {error}
            </p>
            <button
              type="button"
              onClick={() => {
                setError(null)
                void load()
              }}
              className="mt-3 min-h-11 rounded-full border border-teal/40 bg-teal/10 px-5 text-[13px] font-semibold text-teal transition-colors hover:bg-teal/20"
            >
              Try again
            </button>
          </div>
        ) : (
          <p className="mp-rise py-10 text-center text-[13px] text-muted">Loading…</p>
        )
      ) : threads.length === 0 ? (
        <div className="mp-rise py-10 text-center">
          <p className="text-[13px] leading-snug text-muted">
            No messages yet. Every group you are in has a chat, and you can
            message anyone you share a group with.
          </p>
        </div>
      ) : (
        <div className="mp-rise mp-card divide-y divide-line/50 overflow-hidden rounded-[22px]">
          {threads.map(threadRow)}
        </div>
      )}

      {/* ---- archived: the way back from Archive, fetched when opened ---- */}
      {!searchOpen && entries !== undefined && (
        <section className="mp-rise mt-6">
          <button
            type="button"
            onClick={toggleArchived}
            aria-expanded={archivedOpen}
            className="flex min-h-11 w-full items-center justify-between px-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted transition-colors hover:text-text"
          >
            Archived chats
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 transition-transform ${archivedOpen ? 'rotate-90' : ''}`} aria-hidden>
              <path d="m9 5 7 7-7 7" />
            </svg>
          </button>
          {!archivedOpen ? null : archived === undefined ? (
            <p className="px-1 text-[13px] text-muted">Loading…</p>
          ) : archived === null ? (
            <p role="alert" className="px-1 text-[13px] leading-snug text-coral">
              Could not load archived chats.
            </p>
          ) : archived.length === 0 ? (
            <p className="px-1 text-[13px] leading-snug text-muted">No archived chats.</p>
          ) : (
            <div className="mp-card divide-y divide-line/50 overflow-hidden rounded-[22px]">
              {archived.map(threadRow)}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
