import { useCallback, useEffect, useRef, useState } from 'react'
import {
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
import type { DiscussionComment, DiscussionGate, GroupInfo, NewTitle } from '../lib/api'
import { credFlair } from '../lib/cred'
import { refreshRewards, useRewards } from '../lib/rewardsStore'
import { takeBonusHint } from '../lib/rewards'
import { HouseRulesSheet } from './HouseRulesSheet'
import { saidWhy } from '../lib/saidWhy'
import { Sticker } from './Sticker'
import { Take } from './Take'
import type { TakeDoing } from './Take'
import { TakeField } from './TakeField'
import { CtaButton, GroupMark, LockIcon, Problem, SectionTitle } from './ui'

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
  /** Score it alone (offered where the public thread asks for a score). */
  onRate?: () => void
  /** Open this group's round (offered where its thread is sealed). */
  onOpenRound?: (groupId: string) => void
  onOpenUser?: (userId: string) => void
}

/**
 * What people say about one film: a private talk for each of your groups,
 * sealed with the blind rule, and everyone's takes, written by people who have
 * scored it. Reactions are positive only; the reward loop is peer-given and
 * group-scoped (DESIGN.md "Reward loop law").
 */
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
  onOpenUser,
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
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A failed read (the row lookup, or the thread itself), kept apart from
  // `error`, which any action clears: this one stands in for the loading line
  // and carries the retry.
  const [loadError, setLoadError] = useState<string | null>(null)
  /** Bumped by "Try again" to re-run a failed row lookup. */
  const [lookupTry, setLookupTry] = useState(0)
  /** The house rules, asked for by a first post that is waiting on the answer. */
  const [rules, setRules] = useState<{ answer: (agreed: boolean) => void } | null>(null)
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
        (err: unknown) => !cancelled && setLoadError(saidWhy(err, 'The talk could not load.')),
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
      setLoadError(saidWhy(err, 'The talk could not load.'))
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

  /** True once it is up. False when the house rules came up and were turned down. */
  async function post(parentId: string | null, text: string): Promise<boolean> {
    const rowId = titleRowId ?? (await ensureTitleRow(title))
    if (titleRowId === null) setTitleRowId(rowId)
    try {
      await postComment(rowId, scope, parentId, text.trim())
    } catch (err) {
      if (!(err instanceof Error && err.message.includes('accept the community terms'))) throw err
      // The very same words go out once they agree, wherever they were written.
      const agreed = await new Promise<boolean>((answer) => setRules({ answer }))
      setRules(null)
      return agreed ? post(parentId, text) : false
    }
    void refreshRewards(userId)
    // By row id: a first post starts with no row, and reloading without one
    // painted "nothing yet" over the comment just sent, its box now empty.
    await loadLatest.current(rowId)
    return true
  }

  async function submit() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if (await post(null, draft)) {
        setDraft('')
        // a film's take earns once: this one either just did, or never could
        if (scope === null) setTakeOpen(false)
      }
    } catch (err) {
      setError(saidWhy(err, 'It did not post. Your words are still here.'))
    } finally {
      setBusy(false)
    }
  }

  /** A write, then the talk as it now stands. Failures are said on the take. */
  const doing = (plain: string, job: (c: DiscussionComment) => Promise<void>) => async (c: DiscussionComment) => {
    try {
      await job(c)
    } catch (err) {
      throw new Error(saidWhy(err, plain))
    }
    await loadLatest.current()
  }
  const acts: TakeDoing = {
    react: (c, kind) =>
      doing('That did not go through. Try again.', () =>
        c.myReaction === kind ? clearReaction(c.id, userId) : setReaction(c.id, userId, kind),
      )(c),
    reply: async (c, text) => {
      try {
        return await post(c.id, text)
      } catch (err) {
        throw new Error(saidWhy(err, 'It did not post. Your words are still here.'))
      }
    },
    report: doing('It could not be reported. Try again.', (c) => reportComment(c.id, userId, null)),
    // A block is also a report of what earned it (guideline 1.2). First, because
    // once they are blocked the take is no longer yours to report.
    block: doing('They could not be blocked. Try again.', async (c) => {
      await reportComment(c.id, userId, 'Blocked by a user').catch(() => {})
      await blockUser(userId, c.authorId)
    }),
    remove: doing('It could not be deleted. Try again.', (c) => deleteComment(c.id)),
  }

  const topLevel = (comments ?? []).filter((c) => c.parentId === null)
  const reactionTotal = (c: DiscussionComment) => c.reactions.like + c.reactions.funny + c.reactions.fire
  // Top take: the most-reacted top-level comment, two reactions minimum.
  // Ephemeral by design: it recomputes live and never accumulates anywhere.
  const topTakeId = topLevel.reduce<{ id: string | null; n: number }>(
    (best, c) => {
      const n = reactionTotal(c)
      return n >= 2 && n > best.n ? { id: c.id, n } : best
    },
    { id: null, n: 1 },
  ).id
  // A group talks, so it reads downwards and you write at the end. Everyone's
  // takes are separate, so the top one and then the newest come first, and you
  // write above them. Either way, what is new is next to where you write.
  const inOrder =
    scope !== null
      ? topLevel
      : [...topLevel].reverse().sort((a, b) => Number(b.id === topTakeId) - Number(a.id === topTakeId))

  const sealed = scope !== null && gate !== null && !gate.openForMe
  const unscored = scope === null && gate !== null && !gate.rated
  const group = groups.find((g) => g.id === scope)

  const marks = (c: DiscussionComment) =>
    [c.id === topTakeId ? 'Top take' : null, scope ? credFlair(cred.get(c.authorId) ?? 0) : null].filter((m) => m !== null)

  const list = inOrder.length > 0 && (
    <ul className="bleed-x flex flex-col gap-0.5">
      {inOrder.map((c) => {
        const replies = (comments ?? []).filter((r) => r.parentId === c.id)
        return (
          <Take
            key={c.id}
            take={c}
            mine={c.authorId === userId}
            marks={marks(c)}
            doing={acts}
            onOpenUser={onOpenUser}
            replies={
              <ul className="mt-0.5 flex flex-col gap-0.5 empty:mt-0">
                {replies.map((r) => (
                  <Take key={r.id} take={r} mine={r.authorId === userId} marks={marks(r)} doing={acts} onOpenUser={onOpenUser} replies={null} />
                ))}
              </ul>
            }
          />
        )
      })}
    </ul>
  )

  // Tokens for a take: the base, and the way to the long-take bonus.
  const hint = rewards && takeOpen && scope === null ? takeBonusHint(draft.trim().length, rewards.rules) : null
  const holdHours = rewards?.rules.take_bonus?.holdHours ?? 48
  const write = (
    <div className="bleed-x">
      <TakeField
        value={draft}
        onChange={setDraft}
        label="Say something about it"
        placeholder={scope === null ? 'Your take, for everyone' : (composerSeed ?? 'Take a victory lap, or defend your score')}
        action={scope === null ? 'Post it to everyone' : `Post it to ${group?.name ?? 'the group'}`}
        busy={busy}
        onSubmit={() => void submit()}
      />
      {error && <Problem>{error}</Problem>}
      {hint && (
        <p className="t-small mt-2.5 px-5 text-muted">
          {hint.reached
            ? `This earns ${hint.base} tokens, and ${hint.bonus} more for its length after ${holdHours} hours.`
            : `A take earns ${hint.base} tokens. ${hint.remaining} more characters earn ${hint.bonus} on top.`}
        </p>
      )}
    </div>
  )

  return (
    <section ref={sectionRef} className="scroll-mt-4">
      <SectionTitle>The talk</SectionTitle>

      {/* everyone's takes first, then your groups' private talks */}
      {groups.length > 0 && (
        <div className="bleed-x mb-4 flex gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button type="button" aria-pressed={scope === null} onClick={() => setScope(null)} className="mp-chip shrink-0 !px-5">
            Everyone
          </button>
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={scope === g.id}
              onClick={() => setScope(g.id)}
              className="mp-chip shrink-0 whitespace-nowrap !py-0 !pl-0"
            >
              <GroupMark groupId={g.id} name={g.name} size={44} />
              {g.name}
            </button>
          ))}
        </div>
      )}

      {loadError && (
        <Problem className="bleed-x mb-0.5" onRetry={retryLoad}>
          {loadError}
        </Problem>
      )}
      {sealed ? (
        <>
          <div className="flex items-start gap-4">
            <LockIcon size={30} />
            <p className="t-body min-w-0 flex-1">
              Sealed. {group?.name ?? 'The group'} talks about it here once the scores are out and your card is locked.
            </p>
          </div>
          {onOpenRound && scope !== null && (
            <CtaButton tone="quiet" bleed arrow className="mt-4" onClick={() => onOpenRound(scope)}>
              Go to the round
            </CtaButton>
          )}
        </>
      ) : comments === undefined ? (
        // a failed read has said so above, with its retry: no loading line then
        loadError === null && (
          <p role="status" className="t-body text-muted">
            One moment…
          </p>
        )
      ) : (
        <>
          {inOrder.length === 0 && (
            <div className="mb-4 flex items-center gap-4">
              <Sticker name="shouting" className="h-20 shrink-0" />
              <p className="t-body min-w-0 flex-1">
                {scope !== null
                  ? 'Say the thing you said out loud during the credits.'
                  : unscored
                    ? 'Nobody has said anything yet. Score it, then go first.'
                    : 'Nobody has said anything yet. Go first.'}
              </p>
            </div>
          )}
          {scope !== null ? (
            <>
              {list}
              <div className={list ? 'mt-0.5' : ''}>{write}</div>
            </>
          ) : unscored ? (
            <>
              {list}
              {inOrder.length > 0 && <p className="t-body mt-4 text-muted">Everyone here has scored it. Score it to have your say.</p>}
              {onRate && (
                <CtaButton tone="quiet" bleed arrow className={inOrder.length > 0 ? 'mt-3' : ''} onClick={onRate}>
                  Score it alone
                </CtaButton>
              )}
            </>
          ) : (
            <>
              {write}
              {list && <div className="mt-0.5">{list}</div>}
            </>
          )}
          {rewardsOn && scope === null && (
            <p className="t-small mt-4 text-muted">Writers earn tokens for takes, whatever their opinion.</p>
          )}
        </>
      )}

      {rules && <HouseRulesSheet onAgreed={() => rules.answer(true)} onClose={() => rules.answer(false)} />}
    </section>
  )
}
