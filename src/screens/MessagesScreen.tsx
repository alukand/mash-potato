import { useCallback, useEffect, useRef, useState } from 'react'
import {
  acceptDmRequest,
  blockUserRpc,
  declineDmRequest,
  fetchGroupmates,
  fetchInbox,
  fetchPeopleProfiles,
  fetchTermsAccepted,
  onInboxChange,
  searchMessages,
  startDm,
} from '../lib/api'
import type { GroupmateInfo, InboxEntry, MessageHit } from '../lib/api'
import { colorForUser } from '../lib/palette'
import { whenLabel } from '../lib/timeAgo'
import { Avatar } from '../components/avatars'
import { HouseRulesSheet } from '../components/HouseRulesSheet'
import { InboxRow } from '../components/InboxRow'
import { LoadingCards } from '../components/Moments'
import { REQUEST_NOTE, RequestAnswer } from '../components/RequestAnswer'
import { SearchBand } from '../components/SearchBand'
import { Sticker } from '../components/Sticker'
import { Action, Arrow, Chevron, HeaderAction, Problem, SectionTitle } from '../components/ui'
import { saidWhy } from '../lib/saidWhy'

interface MessagesScreenProps {
  userId: string
  /** Bumped by the app on resume or a push tap: load again. */
  refreshTick?: number
  onOpenThread: (conversationId: string) => void
}

/**
 * Every conversation: people waiting for an answer first, then the rest by
 * what happened last. A chat of two takes its name from the groupmate roster;
 * a group's carries its own.
 */
export function MessagesScreen({ userId, refreshTick, onOpenThread }: MessagesScreenProps) {
  const [entries, setEntries] = useState<InboxEntry[] | undefined>(undefined)
  const [people, setPeople] = useState<Map<string, GroupmateInfo>>(new Map())
  const [error, setError] = useState<string | null>(null)
  /** Rows with a call in flight. A set, because two can be answered at once. */
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set())
  const [composing, setComposing] = useState(false)
  const [finding, setFinding] = useState(false)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<MessageHit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  /** Who you were about to write to, while the house rules are up. */
  const [rulesFor, setRulesFor] = useState<GroupmateInfo | null>(null)
  /** undefined = not fetched yet; null = the fetch failed. */
  const [archived, setArchived] = useState<InboxEntry[] | null | undefined>(undefined)
  const [archivedOpen, setArchivedOpen] = useState(false)
  // Archived chats are wanted: their line is open, or a search may name one. A
  // ref, so load() can read it without being rebuilt, which would resubscribe
  // the realtime channel on every toggle.
  const wantArchived = useRef(false)
  const loadSeq = useRef(0)

  const load = useCallback(async () => {
    // A slow reload must not land on top of a newer one.
    const seq = ++loadSeq.current
    try {
      const [inbox, mates, shelved] = await Promise.all([
        fetchInbox(false),
        fetchGroupmates(),
        wantArchived.current ? fetchInbox(true).catch(() => null) : undefined,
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
      setError(saidWhy(err, 'Your messages could not load.'))
      // Do not leave an open disclosure on "Loading…".
      if (wantArchived.current) setArchived((a) => a ?? null)
    }
  }, [])

  useEffect(() => {
    void load()
    return onInboxChange(() => void load())
  }, [load])

  // Realtime does not replay what it missed. Not on mount, which has just loaded.
  const seenTick = useRef(refreshTick)
  useEffect(() => {
    if (seenTick.current === refreshTick) return
    seenTick.current = refreshTick
    void load()
  }, [refreshTick, load])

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
          setSearchError(saidWhy(err, 'The search did not go through. Try again.'))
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
      setError(saidWhy(err, 'That did not go through. Try again.'))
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
      setError(saidWhy(err, 'They could not be blocked. Try again.'))
    } finally {
      markBusy(e.conversationId, false)
    }
  }

  async function openDm(other: GroupmateInfo) {
    markBusy(other.userId, true)
    setError(null)
    try {
      // The server wants the house rules agreed to before a first word to anyone.
      if (!(await fetchTermsAccepted(userId))) {
        setRulesFor(other)
        return
      }
      const id = await startDm(other.userId)
      setComposing(false)
      onOpenThread(id)
    } catch (err) {
      setError(saidWhy(err, 'That chat could not open. Try again.'))
    } finally {
      markBusy(other.userId, false)
    }
  }

  function toggleArchived() {
    const open = !archivedOpen
    wantArchived.current = open
    setArchivedOpen(open)
    if (open) void load()
  }

  // Requests need an answer, so they sit above the ordinary list. Only ones
  // sent TO you: your own unanswered request is just a quiet thread.
  const isRequest = (e: InboxEntry) => e.requestState === 'pending' && e.requestedBy !== userId
  const requests = (entries ?? []).filter(isRequest)
  // A chat of two that nobody has written in was only ever opened: it is not a
  // conversation yet. A group's is, because it is there to be found.
  const threads = (entries ?? []).filter((e) => !isRequest(e) && (e.kind !== 'dm' || e.lastMessageId !== null))
  // `people` also names strangers who wrote to you; these are the ones you know.
  const mates = [...people.values()].filter((p) => p.sharedGroups.length > 0)

  const row = (e: InboxEntry) => (
    <li key={e.conversationId}>
      <InboxRow
        entry={e}
        name={nameFor(e)}
        avatarKey={e.otherUserId ? (people.get(e.otherUserId)?.avatarKey ?? null) : null}
        sender={e.lastSenderId ? people.get(e.lastSenderId)?.displayName : undefined}
        userId={userId}
        onOpen={() => onOpenThread(e.conversationId)}
      />
    </li>
  )

  if (finding) {
    const typed = query.trim().length >= 2
    return (
      <div>
        <HeaderAction>
          <button
            type="button"
            className="mp-chip"
            data-on
            onClick={() => {
              setFinding(false)
              setQuery('')
            }}
          >
            Done
          </button>
        </HeaderAction>
        <SearchBand autoFocus value={query} onChange={setQuery} label="Search your messages" placeholder="Find a message" />
        {!typed ? (
          <p className="t-body mt-4 text-muted">A word someone used, in any chat you are in.</p>
        ) : searchError !== null ? (
          <Problem className="bleed-x mt-0.5">{searchError}</Problem>
        ) : searching && !hits?.length ? (
          <p role="status" className="t-body mt-4 text-muted">
            Looking…
          </p>
        ) : hits === null || hits.length === 0 ? (
          <p className="t-body mt-4">Nobody has said “{query.trim()}”.</p>
        ) : (
          <ul className="bleed-x mt-0.5 flex flex-col gap-0.5">
            {hits.map((h) => {
              const chat = [...(entries ?? []), ...(archived ?? [])].find((e) => e.conversationId === h.conversationId)
              const mine = h.senderId === userId
              const from = mine ? 'You' : people.get(h.senderId)?.displayName
              // A chat of two is named by whoever is not you.
              const who = mine && chat?.kind === 'dm' ? `You to ${nameFor(chat)}` : from
              return (
                <li key={h.messageId}>
                  <button
                    type="button"
                    onClick={() => onOpenThread(h.conversationId)}
                    className="flex min-h-[72px] w-full items-center gap-4 bg-surface px-5 py-3 text-left transition-colors active:bg-surface-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="t-row line-clamp-2 break-words">{h.body}</span>
                      <span className="t-small mt-1 block text-muted">
                        {who ? `${who}, ` : ''}
                        {chat && chat.kind !== 'dm' ? `${nameFor(chat)}, ` : ''}
                        {whenLabel(h.createdAt)}
                      </span>
                    </span>
                    <Arrow />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    )
  }

  return (
    <div>
      <HeaderAction>
        <button type="button" onClick={() => setComposing((v) => !v)} aria-expanded={composing} data-on={composing || undefined} className="mp-chip">
          {composing ? 'Close' : 'New message'}
        </button>
      </HeaderAction>

      {/* The first load's error is shown with its retry, where the list goes. */}
      {error && entries !== undefined && <Problem className="bleed-x mb-4">{error}</Problem>}

      {/* ---- start something new ---- */}
      {composing && (
        <section className="mp-rise mb-10">
          <SectionTitle>Who to?</SectionTitle>
          {mates.length === 0 ? (
            <p className="t-body text-muted">Nobody yet. Whoever you share a group with shows up here.</p>
          ) : (
            <ul className="bleed-x">
              {mates.map((p) => (
                <li key={p.userId}>
                  <button
                    type="button"
                    disabled={busyIds.has(p.userId)}
                    onClick={() => void openDm(p)}
                    className="mp-row flex min-h-[72px] w-full items-center gap-4 px-5 py-2 text-left disabled:opacity-60"
                  >
                    <Avatar avatarKey={p.avatarKey} displayName={p.displayName} color={colorForUser(p.userId)} size={52} />
                    <span className="min-w-0 flex-1">
                      <span className="t-row block truncate">{p.displayName}</span>
                      <span className="t-small block truncate text-muted">{p.sharedGroups.join(', ')}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* ---- someone you do not share a group with ---- */}
      {requests.length > 0 && (
        <section className="mb-10">
          <SectionTitle note={REQUEST_NOTE}>
            {requests.length === 1 ? 'Someone wants to talk' : `${requests.length} people want to talk`}
          </SectionTitle>
          <ul className="bleed-x flex flex-col gap-0.5">
            {requests.map((e) => {
              const other = e.otherUserId
              const busy = busyIds.has(e.conversationId)
              const name = nameFor(e)
              return (
                <li key={e.conversationId} className="bg-surface px-5 pt-4">
                  <div className="flex items-start gap-4 pb-4">
                    <Avatar avatarKey={other ? (people.get(other)?.avatarKey ?? null) : null} displayName={name} color={colorForUser(other ?? e.conversationId)} size={52} />
                    <div className="min-w-0 flex-1">
                      <p className="t-h3 break-words">{name}</p>
                      {/* Four lines, not one: a first message has to be
                          readable before it is answered. */}
                      <p className="t-body mt-1 line-clamp-4 break-words">{e.lastMessagePreview || 'Wants to message you.'}</p>
                    </div>
                  </div>
                  <RequestAnswer
                    name={name}
                    busy={busy}
                    onAccept={() => void answer(e, true)}
                    onIgnore={() => void answer(e, false)}
                    onBlock={other ? () => void blockAndReport(e) : undefined}
                  />
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {/* ---- the conversations ---- */}
      {entries === undefined ? (
        error ? (
          // A failed first load used to sit on "Loading…" for good.
          <Problem
            className="bleed-x"
            onRetry={() => {
              setError(null)
              void load()
            }}
          >
            Your messages could not load.
          </Problem>
        ) : (
          <LoadingCards label="Getting your messages…" />
        )
      ) : threads.length === 0 ? (
        requests.length === 0 && (
          <div>
            <Sticker name="shouting" className="mb-4 h-32" />
            <h2 className="t-h2">Nobody has said anything yet</h2>
            <p className="t-body mt-2 text-muted">Every group you are in has a chat, and you can message anyone you share one with.</p>
          </div>
        )
      ) : (
        <ul className="bleed-x flex flex-col gap-0.5">{threads.map(row)}</ul>
      )}

      {/* ---- the two quiet ways further: a search, and what was put away ---- */}
      {entries !== undefined && (
        <div className="mt-4">
          {threads.length > 0 && (
            <Action
              icon={
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" aria-hidden>
                  <circle cx="10" cy="10" r="7" />
                  <path d="m15 15 7 7" />
                </svg>
              }
              onClick={() => {
                setFinding(true)
                wantArchived.current = true
                void load()
                window.scrollTo(0, 0)
              }}
            >
              Find a message
            </Action>
          )}
          <Action expanded={archivedOpen} icon={<Chevron open={archivedOpen} />} onClick={toggleArchived}>
            Archived
          </Action>
          {!archivedOpen ? null : archived === undefined ? (
            <p role="status" className="t-body text-muted">
              One moment…
            </p>
          ) : archived === null ? (
            <Problem className="bleed-x" onRetry={() => void load()}>
              Archived chats could not load.
            </Problem>
          ) : archived.length === 0 ? (
            <p className="t-body text-muted">Nothing here. Archive a chat from its options and it waits here.</p>
          ) : (
            <ul className="bleed-x flex flex-col gap-0.5">{archived.map(row)}</ul>
          )}
        </div>
      )}

      {rulesFor && (
        <HouseRulesSheet
          yes="Agree and write"
          onAgreed={() => {
            setRulesFor(null)
            void openDm(rulesFor)
          }}
          onClose={() => setRulesFor(null)}
        />
      )}
    </div>
  )
}
