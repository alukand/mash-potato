import { useState } from 'react'
import type { ReactNode } from 'react'
import type { DiscussionComment, ReactionKind } from '../lib/api'
import { colorForUser } from '../lib/palette'
import { agoWords } from '../lib/timeAgo'
import { Ask } from './Ask'
import { BLOCK_NOTE } from './ChatOptions'
import { Avatar } from './avatars'
import { MoreIcon } from './ChatMessage'
import { TAKE_REACTIONS } from '../lib/reactions'
import { TakeField } from './TakeField'
import { Action, Problem } from './ui'
import { saidWhy } from '../lib/saidWhy'

/** What can be done to a take. Each one throws a sentence when it fails. */
export interface TakeDoing {
  react: (take: DiscussionComment, kind: ReactionKind) => Promise<void>
  /** False when it was not sent after all (the house rules were turned down). */
  reply: (take: DiscussionComment, text: string) => Promise<boolean>
  report: (take: DiscussionComment) => Promise<void>
  block: (take: DiscussionComment) => Promise<void>
  remove: (take: DiscussionComment) => Promise<void>
}

/**
 * What one person said about a film, as a band. A reply is a narrower band
 * under it. Trouble is said on the take it happened to.
 */
export function Take({
  take: c,
  mine,
  marks,
  replies,
  doing,
  onOpenUser,
}: {
  take: DiscussionComment
  mine: boolean
  /** "Top take", a group's flair: said after the name, in words. */
  marks: string[]
  /** Null on a reply: replies are not replied to. */
  replies: ReactNode
  doing: TakeDoing
  onOpenUser?: (userId: string) => void
}) {
  const [open, setOpen] = useState<'reply' | 'more' | 'report' | 'block' | 'remove' | null>(null)
  const [draft, setDraft] = useState('')
  const [reported, setReported] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const isReply = replies === null

  // Guarded: each of these waits for a write AND a reload, so without a busy
  // flag a tap looked like nothing had happened and a second tap undid it.
  async function run(job: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await job()
    } catch (err) {
      setError(saidWhy(err, 'That did not go through. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className={isReply ? 'ml-11' : ''}>
      <div className="bg-surface px-5 pt-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={!onOpenUser}
            onClick={() => onOpenUser?.(c.authorId)}
            className="flex min-w-0 items-center gap-3 text-left active:opacity-70"
          >
            <Avatar avatarKey={c.authorAvatarKey} displayName={c.authorName} color={colorForUser(c.authorId)} size={isReply ? 32 : 40} />
            <span className="min-w-0">
              <span className="t-row block truncate">{c.authorName}</span>
              <span className="t-small block text-muted">{[...marks, agoWords(c.createdAt)].join(', ')}</span>
            </span>
          </button>
        </div>

        {c.deleted ? (
          <p className="t-body mt-2 pb-4 text-muted">They took it back.</p>
        ) : (
          <>
            <p className="t-body mt-2.5 whitespace-pre-wrap break-words">{c.body}</p>
            <div className="-ml-2.5 mt-1.5 flex items-center pb-1.5">
              {TAKE_REACTIONS.map((r) => {
                const on = c.myReaction === r.kind
                const count = c.reactions[r.kind]
                return (
                  <button
                    key={r.kind}
                    type="button"
                    disabled={busy}
                    aria-label={count > 0 ? `${r.label}, ${count}` : r.label}
                    aria-pressed={on}
                    onClick={() => void run(() => doing.react(c, r.kind))}
                    className={`t-row flex h-11 min-w-11 items-center justify-center gap-1.5 px-2.5 ${on ? 'bg-accent text-on-accent' : 'active:bg-surface-2'}`}
                  >
                    <span aria-hidden>{r.glyph}</span>
                    {count > 0 && count}
                  </button>
                )
              })}
              {!isReply && (
                <button
                  type="button"
                  aria-expanded={open === 'reply'}
                  onClick={() => setOpen((o) => (o === 'reply' ? null : 'reply'))}
                  className="t-row ml-1.5 h-11 px-2.5 active:opacity-60"
                >
                  Reply
                </button>
              )}
              <button
                type="button"
                aria-label="More"
                aria-expanded={open !== null && open !== 'reply'}
                onClick={() => setOpen((o) => (o === null || o === 'reply' ? 'more' : null))}
                className="-mr-3 ml-auto grid h-11 w-11 place-items-center active:opacity-60"
              >
                <MoreIcon />
              </button>
            </div>
          </>
        )}

        {open === 'more' && (
          <div className="mp-rise pb-2">
            {mine ? (
              <Action onClick={() => setOpen('remove')}>Delete it</Action>
            ) : (
              <>
                {reported ? (
                  <p role="status" className="t-row flex min-h-14 items-center">
                    Reported. It goes to review.
                  </p>
                ) : (
                  <Action onClick={() => setOpen('report')}>Report it</Action>
                )}
                <Action onClick={() => setOpen('block')}>Block {c.authorName}</Action>
              </>
            )}
          </div>
        )}
        {open === 'remove' && (
          <Ask
            question="Delete what you wrote?"
            note="The words go. Replies to it stay."
            yes="Delete it"
            no="Keep it"
            busy={busy}
            onYes={() =>
              void run(async () => {
                await doing.remove(c)
                setOpen(null)
              })
            }
            onNo={() => setOpen(null)}
          />
        )}
        {open === 'report' && (
          <Ask
            question={`Report what ${c.authorName} wrote?`}
            note="It goes to review. Three reports hide it until someone has looked."
            yes="Report it"
            no="Go back"
            busy={busy}
            onYes={() =>
              void run(async () => {
                await doing.report(c)
                // the menu stays: what happened stands where Report was
                setReported(true)
                setOpen('more')
              })
            }
            onNo={() => setOpen('more')}
          />
        )}
        {open === 'block' && (
          <Ask
            question={`Block ${c.authorName}?`}
            note={BLOCK_NOTE}
            yes="Block them"
            no="Go back"
            busy={busy}
            onYes={() => void run(() => doing.block(c))}
            onNo={() => setOpen('more')}
          />
        )}
        {error && <Problem className="bleed-x">{error}</Problem>}
      </div>

      {open === 'reply' && (
        <div className="ml-11 mt-0.5">
          <TakeField
            autoFocus
            value={draft}
            onChange={setDraft}
            label={`Reply to ${c.authorName}`}
            placeholder={`Reply to ${c.authorName}`}
            action="Send the reply"
            busy={busy}
            onSubmit={() =>
              void run(async () => {
                if (!(await doing.reply(c, draft))) return
                setDraft('')
                setOpen(null)
              })
            }
          />
        </div>
      )}
      {replies}
    </li>
  )
}
