import { useState } from 'react'
import type { InboxEntry } from '../lib/api'
import { Ask } from './Ask'
import { Action, Switch } from './ui'

/**
 * What a block does, said the same way wherever it is offered. Precise
 * on purpose: it STOPS a chat of two, but in a group chat it can only hide,
 * because you are both legitimately in the room.
 */
export const BLOCK_NOTE =
  'They cannot message you, and neither of you sees the other\'s takes or solo scores. In a group chat you share, what they write is hidden from you rather than stopped. You can undo it on You, in Settings.'

/** What you can change about one conversation, under its header. */
export function ChatOptions({
  meta,
  name,
  busy,
  onMute,
  onArchive,
  onLeave,
  onBlock,
}: {
  meta: InboxEntry
  name: string
  busy: boolean
  onMute: (muted: boolean) => void
  onArchive: (archived: boolean) => void
  onLeave: () => void
  onBlock: () => void
}) {
  const [asking, setAsking] = useState<'leave' | 'block' | null>(null)
  if (asking) {
    return (
      <div className="pt-4">
        <Ask
          question={asking === 'leave' ? `Leave ${name}?` : `Block ${name}?`}
          note={asking === 'leave' ? 'Someone in it has to add you back.' : BLOCK_NOTE}
          yes={asking === 'leave' ? 'Leave the chat' : 'Block them'}
          no={asking === 'leave' ? 'Stay' : 'Go back'}
          busy={busy}
          onYes={asking === 'leave' ? onLeave : onBlock}
          onNo={() => setAsking(null)}
        />
      </div>
    )
  }
  return (
    <div className="mp-rise pt-2">
      <div className="flex min-h-14 items-center justify-between gap-5">
        <span className="t-row">Notifications</span>
        <Switch checked={!meta.muted} disabled={busy} onChange={(on) => onMute(!on)} label="Notifications for this chat" />
      </div>
      <Action icon={null} disabled={busy} onClick={() => onArchive(!meta.archived)}>
        {meta.archived ? 'Take it out of the archive' : 'Archive this chat'}
      </Action>
      {meta.kind === 'custom' && (
        <Action disabled={busy} onClick={() => setAsking('leave')}>
          Leave this chat
        </Action>
      )}
      {meta.kind === 'dm' && meta.otherUserId && (
        <Action disabled={busy} onClick={() => setAsking('block')}>
          Block {name}
        </Action>
      )}
    </div>
  )
}
