import { useCallback, useEffect, useRef, useState } from 'react'
import {
  acceptDiscussionTerms,
  blockUser,
  clearReaction,
  deleteComment,
  ensureTitleRow,
  fetchDiscussion,
  fetchDiscussionGate,
  fetchGroupCred,
  fetchTakeRewardOpen,
  fetchTitleRowId,
  onDiscussionChange,
  postComment,
  reportComment,
  setReaction,
} from '../lib/api'
import type {
  DiscussionComment,
  DiscussionGate,
  GroupInfo,
  NewTitle,
  ReactionKind,
} from '../lib/api'
import { colorForUser } from '../lib/palette'
import { Avatar } from './avatars'
import { credFlair } from '../lib/cred'
import { refreshRewards, useRewards } from '../lib/rewardsStore'
import { takeBonusHint } from '../lib/rewards'
import { CtaButton, GroupMark, fieldClassSm } from './ui'
import { Sticker } from './Sticker'
import { timeAgo } from '../lib/timeAgo'

interface DiscussionSectionProps {
  /** The title as shown (used to create the titles row on first post). */
  title: NewTitle
  groups: GroupInfo[]
  userId: string
  /** Open on this group's thread (deep link from the reveal panel). */
  initialGroupId?: string | null
  /**
   * The viewer's groups that have a round on this title. With no deep link
   * the section opens on the first of them, else on Everyone.
   */
  roundGroupIds?: readonly string[]
  /** Composer placeholder seed (e.g. the reveal's clash headline). */
  composerSeed?: string | null
  /** Bump when something outside changed the gate (e.g. a rating saved). */
  refreshKey?: number
  /** Open the solo rating (offered where the public thread asks for one). */
  onRate?: () => void
  /** Open this group's round (offered where its thread is sealed). */
  onOpenRound?: (groupId: string) => void
}

const REACTIONS: { kind: ReactionKind; glyph: string; label: string }[] = [
  { kind: 'like', glyph: '\u{1F44D}', label: 'Like' },
  { kind: 'funny', glyph: '\u{1F602}', label: 'Funny' },
  { kind: 'fire', glyph: '\u{1F525}', label: 'Hot take' },
]

// Per-title discussion: private group threads (sealed with the blind rule)
// and the public takes (posting gated on having rated). Reactions are
// positive-only; the reward loop is peer-given and group-scoped (DESIGN.md
// "Reward loop law").
export function DiscussionSection({
  title,
  groups,
  userId,
  initialGroupId = null,
  roundGroupIds,
  composerSeed = null,
  refreshKey = 0,
  onRate,
  onOpenRound,
}: DiscussionSectionProps) {
  // null scope = Everyone (the public takes). A group's thread opens first
  // only for the deep link, or for a group with a round on this title. "One
  // group means that group" put a new member on their starter group's empty
  // private thread on every title, with everyone's takes a tab away.
  const [scope, setScope] = useState<string | null>(
    () => initialGroupId ?? groups.find((g) => roundGroupIds?.includes(g.id))?.id ?? null,
  )
  const [titleRowId, setTitleRowId] = useState<string | null | undefined>(undefined)
  const [comments, setComments] = useState<DiscussionComment[] | undefined>(undefined)
  const [gate, setGate] = useState<DiscussionGate | null>(null)
  const [cred, setCred] = useState<Map<string, number>>(new Map())
  const [body, setBody] = useState('')
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const [replyBody, setReplyBody] = useState('')
  const [busy, setBusy] = useState(false)
  /** Comment id whose reactions are mid-flight (disables that row's chips). */
  const [reactBusyId, setReactBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // A failed read (the row lookup, or the thread itself), kept apart from
  // `error`, which any action clears: this one stands in for the loading line
  // and carries the retry.
  const [loadError, setLoadError] = useState<string | null>(null)
  /** Bumped by "Try again" to re-run a failed row lookup. */
  const [lookupTry, setLookupTry] = useState(0)
  const [termsOpen, setTermsOpen] = useState(false)
  /** Why agreeing failed. Shown in the dialog: the card is behind its overlay. */
  const [termsError, setTermsError] = useState<string | null>(null)
  /** The post that hit the terms gate, re-sent as it was once they agree. */
  const gatedPost = useRef<{ parentId: string | null; text: string } | null>(null)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [confirmAction, setConfirmAction] = useState<
    { kind: 'report' | 'block' | 'delete'; comment: DiscussionComment } | null
  >(null)
  /** Comments reported in this visit: each one shows its acknowledgement. */
  const [reportedIds, setReportedIds] = useState<ReadonlySet<string>>(() => new Set())
  const sectionRef = useRef<HTMLElement | null>(null)
  // Tokens: whether a public take on this film can still earn (the server's
  // answer, so the hint never promises what it will not pay).
  const rewards = useRewards(userId)
  const [takeOpen, setTakeOpen] = useState(false)
  const rewardsOn = rewards?.enabled === true
  useEffect(() => {
    let cancelled = false
    if (!rewardsOn || scope !== null || !titleRowId) {
      setTakeOpen(false)
      return
    }
    fetchTakeRewardOpen(titleRowId)
      .then((open) => !cancelled && setTakeOpen(open))
      .catch(() => !cancelled && setTakeOpen(false))
    return () => {
      cancelled = true
    }
  }, [rewardsOn, scope, titleRowId])

  // Resolve the titles row (it exists once anyone rated, saved, or discussed).
  // A season or episode has a thread of its own, apart from its show's.
  const partSeason = title.part?.season ?? null
  const partEpisode = title.part?.episode ?? null
  useEffect(() => {
    let cancelled = false
    setTitleRowId(undefined)
    setLoadError(null)
    if (title.tmdbId === null) {
      setTitleRowId(null)
      return
    }
    const part = partSeason === null ? null : { season: partSeason, episode: partEpisode }
    fetchTitleRowId(title.tmdbId, title.mediaType, part)
      .then((id) => !cancelled && setTitleRowId(id))
      // A failed lookup is not "nobody has touched this title": answering null
      // made a busy thread read as empty. The row stays unresolved, with a retry.
      .catch(
        (err: unknown) =>
          !cancelled &&
          setLoadError(err instanceof Error ? err.message : 'Could not load the discussion'),
      )
    return () => {
      cancelled = true
    }
  }, [title.tmdbId, title.mediaType, partSeason, partEpisode, refreshKey, lookupTry])

  // Newest call wins: a slower answer for the tab you left must not paint
  // over the one you are on.
  const loadSeq = useRef(0)
  const load = useCallback(async (rowOverride?: string) => {
    const seq = ++loadSeq.current
    // a first post makes the row, and the poster's closure still holds null
    const rowId = rowOverride ?? titleRowId
    if (rowId === undefined) return
    // a fresh attempt: the last failure no longer describes this one
    setLoadError(null)
    if (rowId === null) {
      // nobody has touched this title yet: an empty, open thread
      setComments([])
      setGate({ openForMe: true, rated: false, termsAccepted: true })
      setCred(new Map())
      return
    }
    try {
      const [list, g, credMap] = await Promise.all([
        fetchDiscussion(rowId, scope, userId),
        fetchDiscussionGate(rowId, scope),
        scope ? fetchGroupCred(scope).catch(() => new Map<string, number>()) : Promise.resolve(new Map<string, number>()),
      ])
      if (seq !== loadSeq.current) return
      setComments(list)
      setGate(g)
      setCred(credMap)
    } catch (err) {
      if (seq !== loadSeq.current) return
      setLoadError(err instanceof Error ? err.message : 'Could not load the discussion')
    }
  }, [titleRowId, scope, userId])

  // Handlers await a write before they reload, and the tab can change while
  // they wait. They reload through this, so it is always the thread on screen.
  const loadLatest = useRef(load)
  useEffect(() => {
    loadLatest.current = load
    setComments(undefined)
    // the last thread's gate must not speak for this one: a sealed group's
    // panel sat over the next tab's open thread until its own gate landed
    setGate(null)
    setError(null)
    setReplyTo(null)
    setMenuFor(null)
    setConfirmAction(null)
    void load()
  }, [load])

  // Live thread while it's on screen (RLS trims events per subscriber).
  useEffect(() => {
    if (!titleRowId) return
    return onDiscussionChange(titleRowId, () => void load())
  }, [titleRowId, load])

  // Deep-linked from the reveal: bring the debrief into view once the thread
  // has actually loaded (the page above it lays out asynchronously).
  const scrolledRef = useRef(false)
  useEffect(() => {
    if (!initialGroupId || scrolledRef.current || comments === undefined) return
    scrolledRef.current = true
    requestAnimationFrame(() =>
      sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    )
  }, [initialGroupId, comments])

  // "Try again" on a failed read. With no row id it was the lookup that
  // failed, so that runs again; otherwise the thread does.
  function retryLoad() {
    if (titleRowId === undefined) setLookupTry((n) => n + 1)
    else void load()
  }

  async function submit(parentId: string | null, text: string) {
    const trimmed = text.trim()
    if (trimmed.length === 0 || busy) return
    setBusy(true)
    setError(null)
    try {
      const rowId = titleRowId ?? (await ensureTitleRow(title))
      if (titleRowId === null) setTitleRowId(rowId)
      await postComment(rowId, scope, parentId, trimmed)
      if (parentId) {
        setReplyBody('')
        setReplyTo(null)
      } else {
        setBody('')
        // a film's take earns once: this one either just did, or never could
        if (scope === null) setTakeOpen(false)
      }
      void refreshRewards(userId)
      // By row id: a first post starts with no row, and reloading without one
      // painted "nothing yet" over the comment just sent, its box now empty.
      await loadLatest.current(rowId)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not post that'
      if (message.includes('accept the community terms')) {
        // remember which composer hit the gate: agreeing re-sends that one
        gatedPost.current = { parentId, text: trimmed }
        setTermsError(null)
        setTermsOpen(true)
      } else {
        setError(message)
      }
    } finally {
      setBusy(false)
    }
  }

  async function agreeToTerms() {
    setBusy(true)
    setTermsError(null)
    try {
      await acceptDiscussionTerms()
      setTermsOpen(false)
      // re-send the composer that hit the gate, which is not always the open
      // one: a reply box left open used to go out in place of the top-level post
      const pending = gatedPost.current
      gatedPost.current = null
      if (pending) await submit(pending.parentId, pending.text)
    } catch (err) {
      // only the agreement lands here (submit reports its own failures), and
      // the dialog is still up: say it there, not on the card behind it
      setTermsError(err instanceof Error ? err.message : 'Could not save that')
    } finally {
      setBusy(false)
    }
  }

  // Guarded: this awaits a write AND a full reload, so without a busy flag a
  // tap looked like nothing happened and a second tap silently undid it.
  async function toggleReaction(comment: DiscussionComment, kind: ReactionKind) {
    if (reactBusyId) return
    setError(null)
    setReactBusyId(comment.id)
    try {
      if (comment.myReaction === kind) await clearReaction(comment.id, userId)
      else await setReaction(comment.id, userId, kind)
      await loadLatest.current()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not react')
    } finally {
      setReactBusyId(null)
    }
  }

  async function runConfirmedAction() {
    if (!confirmAction) return
    setBusy(true)
    setError(null)
    try {
      if (confirmAction.kind === 'report') {
        const reportedId = confirmAction.comment.id
        await reportComment(reportedId, userId, null)
        setReportedIds((prev) => new Set(prev).add(reportedId))
      } else if (confirmAction.kind === 'block') {
        await blockUser(userId, confirmAction.comment.authorId)
      } else {
        await deleteComment(confirmAction.comment.id)
      }
      setConfirmAction(null)
      // a report keeps its menu open: the acknowledgement stands where Report
      // was (closing it left no sign that anything had happened)
      if (confirmAction.kind !== 'report') setMenuFor(null)
      await loadLatest.current()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not do that')
    } finally {
      setBusy(false)
    }
  }

  const topLevel = (comments ?? []).filter((c) => c.parentId === null)
  const repliesFor = (id: string) => (comments ?? []).filter((c) => c.parentId === id)
  const reactionTotal = (c: DiscussionComment) =>
    c.reactions.like + c.reactions.funny + c.reactions.fire
  // Top take: the most-reacted top-level comment, two reactions minimum.
  // Ephemeral by design: it recomputes live and never accumulates anywhere.
  const topTakeId = topLevel.reduce<{ id: string | null; n: number }>(
    (best, c) => {
      const n = reactionTotal(c)
      return n >= 2 && n > best.n ? { id: c.id, n } : best
    },
    { id: null, n: 1 },
  ).id

  const sealed = scope !== null && gate !== null && !gate.openForMe
  const publicUnrated = scope === null && gate !== null && !gate.rated
  const composerPlaceholder =
    scope === null
      ? 'Your take, for everyone who rated it…'
      : (composerSeed ?? 'Take a victory lap or defend your score…')

  function renderComment(c: DiscussionComment, isReply: boolean) {
    const flair = scope && !isReply ? credFlair(cred.get(c.authorId) ?? 0) : scope ? credFlair(cred.get(c.authorId) ?? 0) : null
    return (
      <div key={c.id} className={isReply ? 'mt-3 pl-10' : 'border-t border-line/40 py-3.5 first:border-t-0'}>
        <div className="flex items-start gap-2.5">
          <Avatar
            avatarKey={c.authorAvatarKey}
            displayName={c.authorName}
            color={colorForUser(c.authorId)}
            size={32}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-[13px] font-semibold">{c.authorName}</span>
              {flair && (
                <span className="rounded-full border border-gold/30 bg-gold/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wide text-gold">
                  {flair}
                </span>
              )}
              {c.id === topTakeId && (
                <span className="rounded-full border border-teal/30 bg-teal/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wide text-teal">
                  Top take
                </span>
              )}
              <span className="font-mono text-[10px] text-muted">{timeAgo(c.createdAt)}</span>
            </div>
            {c.deleted ? (
              <p className="mt-0.5 text-[13px] leading-snug text-muted">Comment removed.</p>
            ) : (
              <p className="mt-0.5 whitespace-pre-wrap text-[14px] leading-snug">{c.body}</p>
            )}

            {!c.deleted && (
              <div className="mt-1.5 flex items-center gap-1.5">
                {REACTIONS.map((r) => {
                  const count = c.reactions[r.kind]
                  const mine = c.myReaction === r.kind
                  return (
                    <button
                      key={r.kind}
                      type="button"
                      onClick={() => void toggleReaction(c, r.kind)}
                      aria-label={r.label}
                      aria-pressed={mine}
                      disabled={reactBusyId === c.id}
                      className={`flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[12px] transition-colors disabled:opacity-60 ${
                        mine
                          ? 'border-teal/50 bg-teal/10'
                          : 'border-line bg-surface-2 hover:border-teal/40 active:border-teal/40'
                      }`}
                    >
                      <span aria-hidden>{r.glyph}</span>
                      {count > 0 && (
                        <span className="tabular font-mono text-[10px] text-muted">{count}</span>
                      )}
                    </button>
                  )
                })}
                {!isReply && (
                  <button
                    type="button"
                    onClick={() => {
                      setReplyTo((prev) => (prev === c.id ? null : c.id))
                      setReplyBody('')
                    }}
                    className="ml-1 px-2 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted transition-colors hover:text-text active:text-text"
                  >
                    Reply
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuFor((prev) => (prev === c.id ? null : c.id))
                    setConfirmAction(null)
                  }}
                  aria-label="More"
                  className="-my-2 ml-auto grid h-10 w-10 place-items-center rounded-full text-muted transition-colors hover:text-text active:text-text"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <circle cx="5" cy="12" r="1.6" />
                    <circle cx="12" cy="12" r="1.6" />
                    <circle cx="19" cy="12" r="1.6" />
                  </svg>
                </button>
              </div>
            )}

            {menuFor === c.id && !confirmAction && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {c.authorId === userId ? (
                  <button
                    type="button"
                    onClick={() => setConfirmAction({ kind: 'delete', comment: c })}
                    className="rounded-full border border-line px-3 py-1 text-[12px] font-semibold text-muted transition-colors hover:border-coral/50 hover:text-coral"
                  >
                    Delete
                  </button>
                ) : (
                  <>
                    {reportedIds.has(c.id) ? (
                      <p role="status" className="text-[13px] leading-snug text-muted">
                        Reported. It goes to review.
                      </p>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ kind: 'report', comment: c })}
                        className="rounded-full border border-line px-3 py-1 text-[12px] font-semibold text-muted transition-colors hover:border-coral/50 hover:text-coral"
                      >
                        Report
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ kind: 'block', comment: c })}
                      className="rounded-full border border-line px-3 py-1 text-[12px] font-semibold text-muted transition-colors hover:border-coral/50 hover:text-coral"
                    >
                      Block {c.authorName}
                    </button>
                  </>
                )}
              </div>
            )}

            {confirmAction && menuFor === c.id && (
              <div className="mt-2 rounded-2xl border border-coral/30 bg-coral/5 px-3.5 py-2.5">
                <p className="text-[13px] leading-snug text-muted">
                  {confirmAction.kind === 'report' &&
                    'Report this comment? It goes to review; three reports hide it.'}
                  {confirmAction.kind === 'block' &&
                    `Block ${c.authorName}? You will not see each other's comments anywhere.`}
                  {confirmAction.kind === 'delete' &&
                    'Delete your comment? The words go; replies stay.'}
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="flex-1 rounded-full border border-line py-1.5 text-[12px] font-semibold text-muted hover:text-text"
                  >
                    Never mind
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runConfirmedAction()}
                    className="flex-1 rounded-full bg-coral/90 py-1.5 text-[12px] font-bold text-bg transition-transform active:scale-[0.98] disabled:opacity-60"
                  >
                    {confirmAction.kind === 'report'
                      ? 'Report'
                      : confirmAction.kind === 'block'
                        ? 'Block'
                        : 'Delete'}
                  </button>
                </div>
              </div>
            )}

            {replyTo === c.id && (
              <div className="mt-2 flex items-start gap-1.5">
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder={`Reply to ${c.authorName}…`}
                  aria-label={`Reply to ${c.authorName}`}
                  className={`flex-1 resize-none ${fieldClassSm}`}
                />
                <button
                  type="button"
                  disabled={busy || replyBody.trim().length === 0}
                  onClick={() => void submit(c.id, replyBody)}
                  className="shrink-0 rounded-full border border-teal/40 bg-teal/10 px-3.5 py-2 text-[12px] font-semibold text-teal disabled:opacity-50"
                >
                  {busy ? 'Posting…' : 'Reply'}
                </button>
              </div>
            )}

            {repliesFor(c.id).map((r) => renderComment(r, true))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <section ref={sectionRef} className="mt-7 scroll-mt-4">
      <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
        Discussion
      </p>

      {/* scope: everyone's takes first, then your groups' private threads */}
      <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <button
          type="button"
          onClick={() => setScope(null)}
          className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] font-semibold transition-colors ${
            scope === null
              ? 'border-teal/50 bg-teal/10 text-teal'
              : 'border-line bg-surface-2 text-muted hover:text-text'
          }`}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" />
          </svg>
          Everyone
        </button>
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => setScope(g.id)}
            className={`flex shrink-0 items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3.5 text-[12px] font-semibold transition-colors ${
              scope === g.id
                ? 'border-teal/50 bg-teal/10 text-teal'
                : 'border-line bg-surface-2 text-muted hover:text-text'
            }`}
          >
            <GroupMark groupId={g.id} name={g.name} size={22} />
            {g.name}
          </button>
        ))}
      </div>

      <div className="mp-card rounded-[26px] px-5 py-4">
        {sealed ? (
          <div className="py-4 text-center">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mx-auto text-muted" aria-hidden>
              <rect x="4" y="10" width="16" height="11" rx="2.5" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3" />
            </svg>
            <p className="mt-2 text-[13px] leading-snug text-muted">
              This thread opens once the round is revealed and your scores are locked in.
            </p>
            {onOpenRound && (
              <button
                type="button"
                onClick={() => onOpenRound(scope)}
                className="mt-3 min-h-11 rounded-full border border-teal/40 bg-teal/10 px-4 text-[13px] font-semibold text-teal transition-transform active:scale-[0.98]"
              >
                Go to the round
              </button>
            )}
          </div>
        ) : comments === undefined ? (
          // a failed read says so below, with its retry: no loading line then
          loadError === null && (
            <p className="py-4 text-center text-[13px] text-muted">Loading…</p>
          )
        ) : (
          <>
            {topLevel.length === 0 && (
              <div className="flex items-center gap-3 py-2">
                <Sticker name="shouting" className="h-16" />
                <p className="text-[13px] leading-snug text-muted">
                  {scope === null
                    ? gate?.rated
                      ? 'No takes yet. Drop the first one.'
                      : 'No takes yet. Rate it and drop the first one.'
                    : 'Nothing yet. Say the thing you said out loud during the credits.'}
                </p>
              </div>
            )}
            {topLevel.map((c) => renderComment(c, false))}

            {publicUnrated ? (
              <>
                <p className="mt-3 border-t border-line/40 pt-3 text-[13px] leading-snug text-muted">
                  Takes here come from people who rated it. Rate it solo or with a group to
                  join in.
                </p>
                {onRate && (
                  <button
                    type="button"
                    onClick={() => onRate()}
                    className="mt-2.5 min-h-11 rounded-full border border-gold/30 bg-gold/10 px-4 text-[13px] font-semibold text-gold transition-transform active:scale-[0.98]"
                  >
                    Rate it solo
                  </button>
                )}
              </>
            ) : (
              <div className="mt-3 flex items-start gap-1.5 border-t border-line/40 pt-3">
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={composerPlaceholder}
                  aria-label="Add a comment"
                  className={`flex-1 resize-none ${fieldClassSm}`}
                />
                <button
                  type="button"
                  disabled={busy || body.trim().length === 0}
                  onClick={() => void submit(null, body)}
                  className="shrink-0 rounded-full border border-teal/40 bg-teal/10 px-3.5 py-2 text-[12px] font-semibold text-teal disabled:opacity-50"
                >
                  {busy ? 'Posting…' : 'Post'}
                </button>
              </div>
            )}
            {/* Tokens for a take: the base, and the way to the long-take bonus. */}
            {rewards && takeOpen && scope === null && !publicUnrated && (() => {
              const chars = body.trim().length
              const hint = takeBonusHint(chars, rewards.rules)
              const minChars = rewards.rules.take_bonus?.minChars ?? 300
              return (
                <div className="mt-2 flex items-baseline justify-between gap-3">
                  <p className={`text-[12px] leading-snug ${hint.reached ? 'text-gold' : 'text-muted'}`}>
                    {hint.reached
                      ? `Posting earns ${hint.base} tokens, plus a +${hint.bonus} long-take bonus after ${rewards.rules.take_bonus?.holdHours ?? 48} hours.`
                      : `Posting earns ${hint.base} tokens. Write ${hint.remaining} more characters for a +${hint.bonus} long-take bonus.`}
                  </p>
                  <span className={`tabular shrink-0 font-mono text-[11px] ${hint.reached ? 'text-gold' : 'text-muted'}`}>
                    {Math.min(chars, 9999)}/{minChars}
                  </span>
                </div>
              )
            })()}
            {rewardsOn && scope === null && (
              <p className="mt-3 text-[11px] leading-snug text-muted">
                Writers earn tokens for takes, whatever their opinion.
              </p>
            )}
          </>
        )}
        {loadError && (
          <div className={comments === undefined ? 'py-4 text-center' : 'mt-3'}>
            <p role="alert" className="text-[13px] leading-snug text-coral">
              {loadError}
            </p>
            <button
              type="button"
              onClick={retryLoad}
              className="mt-3 min-h-11 rounded-full border border-line px-5 text-[13px] font-semibold text-muted transition-colors hover:text-text active:text-text"
            >
              Try again
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="mt-2 text-[13px] leading-snug text-coral">
            {error}
          </p>
        )}
      </div>

      {/* first-post house rules (guideline 1.2: zero-tolerance agreement) */}
      {termsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-bg/70 backdrop-blur-sm"
          onClick={() => setTermsOpen(false)}
        >
          <div
            role="dialog"
            aria-label="House rules"
            className="mp-card w-full max-w-[480px] rounded-t-[26px] px-6 pb-safe pt-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display text-[22px] font-semibold leading-tight">House rules</h2>
            <p className="mt-2 text-[14px] leading-relaxed text-muted">
              Talk movies, not people. There is zero tolerance for objectionable content or
              abusive behavior here: hateful, harassing, or explicit comments get removed,
              and accounts that post them get ejected. You can report any comment and block
              any user.
            </p>
            {termsError && (
              <p role="alert" className="mt-2 text-[13px] leading-snug text-coral">
                {termsError}
              </p>
            )}
            <CtaButton
              tone="teal"
              disabled={busy}
              onClick={() => void agreeToTerms()}
              className="mt-5 w-full py-3 text-[14px]"
            >
              {busy ? 'One sec…' : 'Agree and post'}
            </CtaButton>
            <button
              type="button"
              onClick={() => setTermsOpen(false)}
              className="mt-3 w-full rounded-full border border-line py-2.5 text-[13px] font-semibold text-muted transition-colors hover:text-text"
            >
              Not now
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
