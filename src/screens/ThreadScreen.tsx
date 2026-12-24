import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  acceptDiscussionTerms,
  acceptDmRequest,
  blockUserRpc,
  declineDmRequest,
  deleteMessage,
  fetchGroupmates,
  fetchInbox,
  fetchLatestSession,
  fetchPeopleProfiles,
  fetchReadReceipts,
  fetchTermsAccepted,
  fetchThread,
  leaveChat,
  markConversationRead,
  onThreadChange,
  reportMessage,
  sendMessage,
  setConversationPrefs,
  toggleMessageReaction,
  typingChannel,
} from '../lib/api'
import type { InboxEntry, MessageEntry, MessageReactionKind } from '../lib/api'
import { atEnd, gapToEnd, pageEnd } from '../lib/pageEnd'
import { colorForUser } from '../lib/palette'
import { dayLabel } from '../lib/timeAgo'
import type { OpenTitle } from '../lib/urlState'
import { Avatar } from '../components/avatars'
import { ChatMessage } from '../components/ChatMessage'
import { ChatOptions } from '../components/ChatOptions'
import { Composer } from '../components/Composer'
import { MessageSheet } from '../components/MessageSheet'
import { LoadingCards } from '../components/Moments'
import { REQUEST_NOTE, RequestAnswer } from '../components/RequestAnswer'
import { Sticker } from '../components/Sticker'
import { Action, BackButton, CtaButton, GroupMark, Problem, SettingsButton } from '../components/ui'
import { saidWhy } from '../lib/saidWhy'

interface ThreadScreenProps {
  conversationId: string
  userId: string
  /**
   * Bumped by the app when it comes back to the foreground or a push is tapped.
   * Realtime does not replay what it missed, so the messages load again.
   */
  refreshTick?: number
  onOpenTitle: OpenTitle
  onOpenPlaylist: (playlistId: string) => void
  onOpenUser: (userId: string) => void
  onOpenGroup: (groupId: string) => void
  onBack: () => void
}

const dayKey = (iso: string) => new Date(iso).toDateString()

/** A pause this long starts a new run, so the time it was sent is printed. */
const PAUSE_MS = 30 * 60_000

/** One fetchThread page. A full one means there may be more behind it. */
const PAGE = 40
/** How close to the end of the page still counts as following along. */
const NEAR_END = 120

/**
 * Fold one fetched page (newest first) into what is loaded. The page starts
 * just below `afterId` (null: at the newest message) and replaces the span it
 * covers, so a message inside that span that did not come back (hidden by a
 * report or a block) leaves the list too. Null when `afterId` is no longer
 * loaded. `hasEarlier` is null when this page does not change the answer.
 */
function foldPage(
  loaded: MessageEntry[],
  page: MessageEntry[],
  afterId: string | null,
): { list: MessageEntry[]; hasEarlier: boolean | null } | null {
  const start = afterId === null ? 0 : loaded.findIndex((m) => m.id === afterId) + 1
  if (afterId !== null && start === 0) return null
  const head = loaded.slice(0, start)
  // A short page reached the first message: nothing older exists.
  if (page.length < PAGE) return { list: [...head, ...page], hasEarlier: false }
  const oldestId = page[page.length - 1].id
  const end = loaded.findIndex((m, i) => i >= start && m.id === oldestId)
  // A full page that runs past what is loaded: there may be more behind it.
  if (end < 0) return { list: [...head, ...page], hasEarlier: true }
  return { list: [...head, ...page, ...loaded.slice(end + 1)], hasEarlier: null }
}

/**
 * One conversation. Messages arrive newest-first from the API and are flipped
 * for display, so the newest sits at the bottom like every other chat.
 */
export function ThreadScreen({
  conversationId,
  userId,
  refreshTick,
  onOpenTitle,
  onOpenPlaylist,
  onOpenUser,
  onOpenGroup,
  onBack,
}: ThreadScreenProps) {
  const [messages, setMessages] = useState<MessageEntry[] | undefined>(undefined)
  const [meta, setMeta] = useState<InboxEntry | null>(null)
  const [people, setPeople] = useState<Map<string, { displayName: string; avatarKey: string | null }>>(new Map())
  const [receipts, setReceipts] = useState<{ userId: string; lastReadAt: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** The film this group is scoring blind right now. */
  const [blindFilm, setBlindFilm] = useState<string | null>(null)
  /** Message the action sheet is open for. */
  const [actionFor, setActionFor] = useState<MessageEntry | null>(null)
  const [replyTo, setReplyTo] = useState<MessageEntry | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  /** undefined = not checked yet; false = show the house rules first. */
  const [termsOk, setTermsOk] = useState<boolean | undefined>(undefined)
  /** Who is typing right now; entries expire on their own. */
  const [typers, setTypers] = useState<Set<string>>(new Set())
  /** A full last page: there may be older messages to show. */
  const [hasEarlier, setHasEarlier] = useState(false)
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  /** A confirmation shown above the composer; it clears itself. */
  const [notice, setNotice] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)
  const typingRef = useRef<ReturnType<typeof typingChannel> | null>(null)
  const loadSeq = useRef(0)
  /** Which inbox list this chat was last found in. */
  const archivedRef = useRef(false)
  /** The list as the fetches see it. A merge needs the current one, not
   *  whichever render a callback closed over. */
  const loadedRef = useRef<MessageEntry[] | undefined>(undefined)
  /** What the next paint does to the scroll position: go to the end, or hold
   *  the reader's place (`top` is where the end of the list sat before). */
  const scrollPlanRef = useRef<'end' | { top: number } | null>(null)
  /** True while the reader rests on the end of the page. A scroll listener
   *  keeps it, so a render can tell where they were before it grew the page. */
  const pinnedRef = useRef(true)

  const commit = useCallback((list: MessageEntry[], earlier: boolean | null) => {
    loadedRef.current = list
    setMessages(list)
    if (earlier !== null) setHasEarlier(earlier)
  }, [])

  const load = useCallback(async () => {
    // A slow reload must not land on top of a newer one.
    const seq = ++loadSeq.current
    try {
      const [page, inbox, mates, reads] = await Promise.all([
        fetchThread(conversationId, userId, { limit: PAGE }),
        fetchInbox(archivedRef.current).catch(() => [] as InboxEntry[]),
        fetchGroupmates().catch(() => []),
        fetchReadReceipts(conversationId).catch(() => []),
      ])
      if (seq !== loadSeq.current) return
      let entry = inbox.find((e) => e.conversationId === conversationId) ?? null
      if (!entry) {
        // An archived chat is only in the other list, and a push can open one.
        const rest = await fetchInbox(!archivedRef.current).catch(() => [] as InboxEntry[])
        if (seq !== loadSeq.current) return
        entry = rest.find((e) => e.conversationId === conversationId) ?? null
      }
      if (entry) archivedRef.current = entry.archived

      // Merge the newest page in, never replace: earlier pages stay loaded.
      const before = loadedRef.current
      const folded = foldPage(before ?? [], page, null)
      if (!folded) return
      const known = new Set((before ?? []).map((m) => m.id))
      const arrived = before === undefined ? [] : page.filter((m) => !known.has(m.id))
      // Go to the end once, on opening. After that only for a new newest
      // message that lands while the reader is near the end: a reaction, or
      // a message arriving while they read further up, must not move them.
      if (
        before === undefined ||
        (page.length > 0 && !known.has(page[0].id) && gapToEnd() <= NEAR_END)
      ) {
        scrollPlanRef.current = 'end'
      }
      if (arrived.length > 0) {
        // Their message is here, so they have stopped typing it.
        setTypers((prev) => {
          const next = new Set(prev)
          for (const m of arrived) next.delete(m.senderId)
          return next.size === prev.size ? prev : next
        })
      }
      commit(folded.list, folded.hasEarlier)
      setReceipts(reads)
      setMeta(entry)
      const roster = new Map<string, { displayName: string; avatarKey: string | null }>(mates.map((m) => [m.userId, m]))
      // Same as the inbox: a stranger who messaged you is not a groupmate, so
      // the header would read "Someone" without this.
      if (entry?.kind === 'dm' && entry.otherUserId && !roster.has(entry.otherUserId)) {
        const extra = await fetchPeopleProfiles([entry.otherUserId])
        if (seq !== loadSeq.current) return
        const p = extra.get(entry.otherUserId)
        if (p) roster.set(entry.otherUserId, p)
      }
      setPeople(roster)
      setError(null)
      if (entry?.groupId) {
        const latest = await fetchLatestSession(entry.groupId).catch(() => null)
        if (seq !== loadSeq.current) return
        setBlindFilm(latest?.state === 'blind' ? latest.titleName : null)
      }
    } catch (err) {
      if (seq !== loadSeq.current) return
      setError(saidWhy(err, 'This chat could not load.'))
    }
  }, [conversationId, userId, commit])

  useEffect(() => {
    void load()
    return onThreadChange(conversationId, () => void load())
  }, [load, conversationId])

  // Not on mount: the effect above already loads.
  const seenTick = useRef(refreshTick)
  useEffect(() => {
    if (seenTick.current === refreshTick) return
    seenTick.current = refreshTick
    void load()
  }, [refreshTick, load])

  // Typing pings, and word that someone has read. Each ping clears itself
  // after ~4s, so a sender who goes quiet (or drops off) never leaves a stuck
  // "typing…".
  useEffect(() => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>()
    const chan = typingChannel(
      conversationId,
      userId,
      (from) => {
        setTypers((prev) => new Set(prev).add(from))
        clearTimeout(timers.get(from))
        timers.set(
          from,
          setTimeout(() => {
            setTypers((prev) => {
              const next = new Set(prev)
              next.delete(from)
              return next
            })
          }, 4000),
        )
      },
      () => {
        fetchReadReceipts(conversationId)
          .then((reads) => typingRef.current === chan && setReceipts(reads))
          .catch(() => {})
      },
    )
    typingRef.current = chan
    return () => {
      for (const t of timers.values()) clearTimeout(t)
      chan.stop()
      typingRef.current = null
      setTypers(new Set())
    }
  }, [conversationId, userId])

  // Ask before you type, not after a rejected send.
  useEffect(() => {
    let cancelled = false
    fetchTermsAccepted(userId)
      .then((ok) => !cancelled && setTermsOk(ok))
      .catch(() => !cancelled && setTermsOk(true))
    return () => {
      cancelled = true
    }
  }, [userId])

  /** Someone you share no group with is waiting for an answer. */
  const theirRequest = meta?.requestState === 'pending' && meta.requestedBy !== userId

  // Opening a thread reads it; so does every new message while you are here.
  // A request does not count as read until it is answered: they would see it.
  const mayRead = meta !== null && !theirRequest
  useEffect(() => {
    if (messages === undefined || !mayRead) return
    markConversationRead(conversationId)
      .then(() => typingRef.current?.read())
      .catch(() => {})
  }, [conversationId, messages, mayRead])

  // Before paint, so the reader never sees the list jump.
  useLayoutEffect(() => {
    const plan = scrollPlanRef.current
    scrollPlanRef.current = null
    if (plan === 'end') {
      // The true end of the page, not the last message: the composer is
      // sticky, so stopping short leaves it pinned over that message.
      window.scrollTo(0, pageEnd())
    } else if (plan && bottomRef.current) {
      // Earlier messages went in above: put what was on screen back.
      window.scrollBy(0, bottomRef.current.getBoundingClientRect().top - plan.top)
    }
  }, [messages])

  useEffect(() => {
    const onScroll = () => {
      pinnedRef.current = atEnd()
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // A reader resting on the end stays there when the page grows under them
  // (a reaction, "Seen", the typing line, a taller composer). The composer
  // is sticky, so whatever was added would otherwise sit behind it. Anyone
  // who has scrolled up, even a little, is left alone.
  useLayoutEffect(() => {
    if (pinnedRef.current && !atEnd()) window.scrollTo(0, pageEnd())
  })

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(t)
  }, [notice])

  // load() refetches only the newest page. A message further back needs its
  // own page fetched again, or a reaction, delete or report on it never shows.
  async function refreshOlder(messageId: string) {
    const list = loadedRef.current ?? []
    const at = list.findIndex((m) => m.id === messageId)
    if (at < PAGE) return
    const after = list[at - 1]
    const page = await fetchThread(conversationId, userId, {
      limit: PAGE,
      before: { createdAt: after.createdAt, id: after.id },
    })
    const folded = foldPage(loadedRef.current ?? [], page, after.id)
    if (folded) commit(folded.list, folded.hasEarlier)
  }

  /** `touched` is the message the action was about, if it was about one. */
  async function run(label: string, fn: () => Promise<unknown>, touched?: string) {
    setBusy(true)
    setError(null)
    try {
      await fn()
      await load()
      if (touched) await refreshOlder(touched)
    } catch (err) {
      setError(saidWhy(err, label))
    } finally {
      setBusy(false)
    }
  }

  async function showEarlier() {
    const list = loadedRef.current
    const oldest = list?.[list.length - 1]
    if (!oldest || loadingEarlier) return
    setLoadingEarlier(true)
    setError(null)
    try {
      const page = await fetchThread(conversationId, userId, {
        limit: PAGE,
        before: { createdAt: oldest.createdAt, id: oldest.id },
      })
      const folded = foldPage(loadedRef.current ?? [], page, oldest.id)
      if (folded) {
        // Measured before the new rows exist, so the list can be put back
        // exactly where the reader left it.
        const end = bottomRef.current
        if (end) scrollPlanRef.current = { top: end.getBoundingClientRect().top }
        commit(folded.list, folded.hasEarlier)
      }
    } catch (err) {
      setError(saidWhy(err, 'Earlier messages could not load. Try again.'))
    } finally {
      setLoadingEarlier(false)
    }
  }

  // From the options in a chat of two, or from one of their messages anywhere.
  // Passing the conversation files a report for their latest message: a block
  // has to reach us, not just hide them (guideline 1.2).
  function blockSender(senderId: string) {
    void run('They could not be blocked. Try again.', async () => {
      await blockUserRpc(senderId, conversationId)
      if (meta?.kind === 'dm') {
        onBack()
      } else {
        // In a group their messages are hidden now, on every loaded page:
        // start again from the newest one rather than keep stale rows.
        loadedRef.current = undefined
      }
    })
  }

  async function send(text: string): Promise<boolean> {
    setError(null)
    try {
      await sendMessage(conversationId, { body: text, replyToId: replyTo?.id ?? null })
    } catch (err) {
      setError(saidWhy(err, 'That did not send. Try again.'))
      return false
    }
    setReplyTo(null)
    // Sending takes you to the end; load() keeps you there as it lands.
    window.scrollTo(0, pageEnd())
    void load()
    return true
  }

  const react = (id: string, kind: MessageReactionKind) => void run('That did not go through. Try again.', () => toggleMessageReaction(id, kind), id)

  const other = meta?.kind === 'dm' ? meta.otherUserId : null
  const title =
    meta === null ? '' : meta.kind === 'dm' ? ((other && people.get(other)?.displayName) ?? 'Someone') : (meta.title ?? 'Chat')
  const isGroupish = meta !== null && meta.kind !== 'dm'
  const openWho = other ? () => onOpenUser(other) : meta?.groupId ? () => onOpenGroup(meta.groupId as string) : null
  const nameOf = (id: string) => (id === userId ? 'You' : people.get(id)?.displayName)
  const ordered = [...(messages ?? [])].reverse()
  const iRequested = meta?.requestState === 'pending' && meta.requestedBy === userId

  // "Seen" sits under my newest message, if anyone else has read past it.
  const myLast = [...ordered].reverse().find((m) => m.senderId === userId && !m.deleted)
  const seenBy = myLast
    ? receipts.filter((r) => r.userId !== userId && new Date(r.lastReadAt) >= new Date(myLast.createdAt)).length
    : 0
  /** Two messages in a row from one person, close enough to read as one breath. */
  const together = (a: MessageEntry | undefined, b: MessageEntry | undefined) =>
    a !== undefined &&
    b !== undefined &&
    a.kind !== 'system' &&
    b.kind !== 'system' &&
    a.senderId === b.senderId &&
    dayKey(a.createdAt) === dayKey(b.createdAt) &&
    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() < PAUSE_MS

  return (
    <div className="flex min-h-[100dvh] flex-col px-5">
      {/* Sticky like the composer, so Back and the options stay in reach deep
          in a long thread, with the menu and any error held under them. It
          carries the top safe area itself: stuck at 0 it would otherwise
          slide under the status bar. */}
      <div className="bleed sticky top-0 z-10 bg-surface pb-3 pt-safe">
        <header className="flex min-h-11 items-center gap-3">
          <BackButton onClick={onBack} />
          <h1 className="min-w-0 flex-1">
            <button
              type="button"
              disabled={openWho === null}
              onClick={() => openWho?.()}
              className="flex max-w-full items-center gap-3 text-left active:opacity-70"
            >
              {meta &&
                (isGroupish ? (
                  <GroupMark groupId={meta.groupId ?? meta.conversationId} name={title} size={40} />
                ) : (
                  <Avatar avatarKey={other ? people.get(other)?.avatarKey : null} displayName={title} color={colorForUser(other ?? conversationId)} size={40} />
                ))}
              <span className="t-h3 min-w-0 truncate py-1">{title}</span>
            </button>
          </h1>
          {/* Nothing to open until the chat's details are in. */}
          {meta && <SettingsButton label="Options" open={menuOpen} onClick={() => setMenuOpen((v) => !v)} />}
        </header>

        {menuOpen && meta && (
          <ChatOptions
            meta={meta}
            name={title}
            busy={busy}
            onMute={(muted) => void run('That did not change. Try again.', () => setConversationPrefs(conversationId, { muted }))}
            onArchive={(archived) =>
              void run('That did not change. Try again.', async () => {
                await setConversationPrefs(conversationId, { archived })
                // Out of the archive it stays open: the chat is back, and this is it.
                if (archived) onBack()
                else setMenuOpen(false)
              })
            }
            onLeave={() =>
              void run('You could not leave. Try again.', async () => {
                await leaveChat(conversationId)
                onBack()
              })
            }
            onBlock={() => other && blockSender(other)}
          />
        )}

        {/* The first load's error is shown with its retry, down in the list. */}
        {error && messages !== undefined && <Problem className="bleed-x -mb-3 mt-3">{error}</Problem>}
      </div>

      {/* Etiquette, not enforcement: RLS already stops anyone SEEING a score
          early, and people can text outside the app anyway. */}
      {blindFilm && <p className="t-small bleed bg-surface-2 py-3">{blindFilm} is being scored blind. No spoilers until everyone has locked.</p>}
      {iRequested && <p className="t-small bleed bg-surface-2 py-3">Waiting for them to accept. You can send one message until they do.</p>}

      {/* ---- the messages ---- */}
      <div className="min-h-0 flex-1 pb-5">
        {hasEarlier && (
          <Action disabled={loadingEarlier} icon={null} onClick={() => void showEarlier()}>
            {loadingEarlier ? 'One moment…' : 'Show earlier messages'}
          </Action>
        )}
        {messages === undefined ? (
          error ? (
            // A failed first load used to sit on "Loading…" for good.
            <Problem
              className="bleed-x mt-4"
              onRetry={() => {
                setError(null)
                void load()
              }}
            >
              This chat could not load.
            </Problem>
          ) : (
            <div className="pt-6">
              <LoadingCards label="Opening the chat…" />
            </div>
          )
        ) : ordered.length === 0 ? (
          <div className="pt-10">
            <Sticker name="shouting" className="mb-4 h-32" />
            <h2 className="t-h2">Say the first thing</h2>
            <p className="t-body mt-2 text-muted">{isGroupish ? 'Everyone in the group reads it here.' : `Only you and ${title} read it.`}</p>
          </div>
        ) : (
          ordered.map((m, i) => {
            const prev = ordered[i - 1]
            const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt)
            const mine = m.senderId === userId
            return (
              <Fragment key={m.id}>
                {newDay && <h2 className={`t-row ${i === 0 ? 'mt-5' : 'mt-9'}`}>{dayLabel(m.createdAt)}</h2>}
                {m.kind === 'system' ? (
                  <p className="t-small mt-4 text-muted">{m.body}</p>
                ) : (
                  <ChatMessage
                    message={m}
                    mine={mine}
                    named={isGroupish && !mine}
                    startsRun={!together(prev, m)}
                    endsRun={!together(m, ordered[i + 1])}
                    quoted={m.replyTo ? nameOf(m.replyTo.senderId) : undefined}
                    seen={m.id === myLast?.id && seenBy > 0 ? (isGroupish ? `seen by ${seenBy}` : 'seen') : undefined}
                    busy={busy}
                    onActions={() => setActionFor(m)}
                    onReact={(kind) => react(m.id, kind)}
                    onOpenTitle={onOpenTitle}
                    onOpenPlaylist={onOpenPlaylist}
                  />
                )}
              </Fragment>
            )
          })
        )}
        {typers.size > 0 && (
          <p className="t-small mt-4 text-muted">
            {typers.size === 1 ? `${nameOf([...typers][0]) ?? 'Someone'} is typing…` : `${typers.size} people are typing…`}
          </p>
        )}
        <div ref={bottomRef} />
      </div>

      {/* ---- where you write ---- */}
      <div className="bleed-x sticky bottom-0 z-10 bg-surface pb-[env(safe-area-inset-bottom)]">
        {notice && (
          <p role="status" className="t-small bg-surface-2 px-5 py-3 font-bold">
            {notice}
          </p>
        )}
        {theirRequest ? (
          // Their notification opens this page, not the inbox. No field yet:
          // writing back would accept them without saying so.
          <div className="px-5 pt-5">
            <p className="t-h3 break-words">{title} wants to talk</p>
            <p className="t-body mb-4 mt-1.5">{REQUEST_NOTE}</p>
            <RequestAnswer
              name={title}
              busy={busy}
              onAccept={() => void run('That did not go through. Try again.', () => acceptDmRequest(conversationId))}
              onIgnore={() =>
                void run('That did not go through. Try again.', async () => {
                  await declineDmRequest(conversationId)
                  onBack()
                })
              }
              onBlock={other ? () => blockSender(other) : undefined}
            />
          </div>
        ) : termsOk === false ? (
          // The house rules, shown BEFORE the first message rather than as a
          // rejected send (App Review 1.2: zero-tolerance agreement).
          <div className="pt-5">
            <p className="t-h3 px-5">House rules</p>
            <p className="t-body mb-4 mt-1.5 px-5">
              No harassment, hate, or objectionable content, in public or in a private chat. Accounts that post it are
              removed. You can report any message and block anyone.
            </p>
            <CtaButton
              disabled={busy}
              onClick={() =>
                void run('That did not save. Try again.', async () => {
                  await acceptDiscussionTerms()
                  setTermsOk(true)
                })
              }
            >
              Agree and start messaging
            </CtaButton>
          </div>
        ) : (
          <Composer
            draftKey={`${userId}/${conversationId}`}
            replyTo={replyTo}
            replyName={replyTo ? (replyTo.senderId === userId ? 'yourself' : replyTo.senderName) : ''}
            onCancelReply={() => setReplyTo(null)}
            onSend={send}
            onTyping={() => typingRef.current?.ping()}
          />
        )}
      </div>

      {actionFor && (
        <MessageSheet
          key={actionFor.id}
          message={actionFor}
          mine={actionFor.senderId === userId}
          busy={busy}
          onClose={() => setActionFor(null)}
          onReact={(kind) => {
            setActionFor(null)
            react(actionFor.id, kind)
          }}
          onReply={() => {
            setActionFor(null)
            setReplyTo(actionFor)
          }}
          onDelete={() => {
            setActionFor(null)
            void run('It could not be deleted. Try again.', () => deleteMessage(actionFor.id), actionFor.id)
          }}
          onReport={() => {
            setActionFor(null)
            void run(
              'It could not be reported. Try again.',
              async () => {
                await reportMessage(actionFor.id, null)
                setNotice('Reported. It goes to review.')
              },
              actionFor.id,
            )
          }}
          onBlock={() => {
            setActionFor(null)
            blockSender(actionFor.senderId)
          }}
        />
      )}
    </div>
  )
}
