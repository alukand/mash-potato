import type { InboxEntry } from '../lib/api'
import { colorForUser } from '../lib/palette'
import { whenLabel } from '../lib/timeAgo'
import { Avatar } from './avatars'
import { GroupMark } from './ui'

/**
 * One conversation: a group is a square, a person is a circle, as everywhere.
 * What is new in it stands at the end, in light.
 */
export function InboxRow({
  entry: e,
  name,
  avatarKey,
  sender,
  userId,
  onOpen,
}: {
  entry: InboxEntry
  name: string
  /** The other person's face, in a chat of two. */
  avatarKey: string | null
  /** Who wrote the last message, in a group. Undefined when that is not known. */
  sender?: string
  userId: string
  onOpen: () => void
}) {
  const mine = e.lastSenderId === userId
  const who = mine ? 'You' : e.kind === 'dm' ? undefined : sender
  const shared = e.lastMessageKind === 'title' || e.lastMessageKind === 'playlist'
  const last = !e.lastMessagePreview
    ? e.lastMessageId
      ? 'Message deleted'
      : 'Nothing said yet'
    : e.lastMessageKind === 'system'
      ? e.lastMessagePreview
      : shared
        ? `${who ? `${who} shared` : 'Shared'} ${e.lastMessagePreview}`
        : `${who ? `${who}: ` : ''}${e.lastMessagePreview}`
  const fresh = e.unreadCount > 0
  return (
    <button type="button" onClick={onOpen} className="flex min-h-[88px] w-full bg-surface text-left transition-colors active:bg-surface-2">
      {e.kind === 'dm' ? (
        <span className="grid w-[88px] shrink-0 place-items-center">
          <Avatar avatarKey={avatarKey} displayName={name} color={colorForUser(e.otherUserId ?? e.conversationId)} size={64} />
        </span>
      ) : (
        <GroupMark groupId={e.groupId ?? e.conversationId} name={name} size={88} />
      )}
      <span className="flex min-w-0 flex-1 flex-col justify-center py-2.5 pl-4 pr-4">
        <span className="flex items-baseline justify-between gap-3">
          <span className="t-h3 min-w-0 truncate">{name}</span>
          <span className="t-small shrink-0 text-muted">{whenLabel(e.lastMessageAt)}</span>
        </span>
        <span className="mt-1 flex items-center gap-2">
          <span className={`t-body min-w-0 flex-1 truncate ${fresh ? '' : 'text-muted'}`}>{last}</span>
          {e.muted && (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="shrink-0 text-muted" role="img" aria-label="Muted">
              <path d="M3 3l18 18M18 8a6 6 0 0 0-9-5M6 9v3l-2 4h12M10 20h4" />
            </svg>
          )}
        </span>
      </span>
      {fresh && (
        <span className="t-num grid w-12 shrink-0 place-items-center bg-accent text-on-accent" style={{ fontSize: e.unreadCount > 99 ? 19 : 24, fontWeight: 700 }}>
          <span className="sr-only">, new: </span>
          {e.unreadCount > 99 ? '99+' : e.unreadCount}
        </span>
      )}
    </button>
  )
}
