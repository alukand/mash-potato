import { useState } from 'react'
import type { MessageEntry, MessageReactionKind } from '../lib/api'
import { Ask } from './Ask'
import { BLOCK_NOTE } from './ChatOptions'
import { MESSAGE_REACTIONS } from '../lib/reactions'
import { Sheet, SheetHead } from './Sheet'
import { Action } from './ui'

/**
 * What you can do with one message. Through the app's Sheet, which holds focus
 * and closes on Escape or a tap outside.
 */
export function MessageSheet({
  message: m,
  mine,
  busy,
  onReact,
  onReply,
  onDelete,
  onReport,
  onBlock,
  onClose,
}: {
  message: MessageEntry
  mine: boolean
  busy: boolean
  onReact: (kind: MessageReactionKind) => void
  onReply: () => void
  onDelete: () => void
  onReport: () => void
  onBlock: () => void
  onClose: () => void
}) {
  const [asking, setAsking] = useState<'delete' | 'report' | 'block' | null>(null)
  return (
    <Sheet label="Message options" onClose={onClose}>
      <SheetHead>{mine ? 'Your message' : m.senderName}</SheetHead>
      {asking === null ? (
        <>
          <p className="t-body -mt-2 mb-5 line-clamp-3 break-words text-muted">{m.body || m.shareTitle?.name || m.sharePlaylist?.name}</p>
          <div className="bleed-x mb-2 flex gap-0.5">
            {MESSAGE_REACTIONS.map((r) => (
              <button
                key={r.kind}
                type="button"
                disabled={busy}
                aria-label={r.label}
                aria-pressed={m.myReaction === r.kind}
                onClick={() => onReact(r.kind)}
                className={`grid h-16 flex-1 place-items-center text-[28px] leading-none ${
                  m.myReaction === r.kind ? 'bg-accent' : 'bg-surface-2 active:brightness-110'
                }`}
              >
                <span aria-hidden>{r.glyph}</span>
              </button>
            ))}
          </div>
          <Action onClick={onReply}>Reply</Action>
          {mine ? (
            <Action onClick={() => setAsking('delete')}>Delete it</Action>
          ) : (
            <>
              <Action onClick={() => setAsking('report')}>Report it</Action>
              {/* Without this, blocking someone in a group chat meant opening a
                  chat with them first. */}
              <Action onClick={() => setAsking('block')}>Block {m.senderName}</Action>
            </>
          )}
        </>
      ) : asking === 'delete' ? (
        <Ask
          question="Delete your message?"
          note="The words go. A reply to it keeps its place."
          yes="Delete it"
          no="Keep it"
          busy={busy}
          onYes={onDelete}
          onNo={() => setAsking(null)}
        />
      ) : asking === 'report' ? (
        <Ask
          question="Report this message?"
          note="It goes to review. In a chat of two it is hidden from you straight away."
          yes="Report it"
          no="Go back"
          busy={busy}
          onYes={onReport}
          onNo={() => setAsking(null)}
        />
      ) : (
        <Ask question={`Block ${m.senderName}?`} note={BLOCK_NOTE} yes="Block them" no="Go back" busy={busy} onYes={onBlock} onNo={() => setAsking(null)} />
      )}
    </Sheet>
  )
}
