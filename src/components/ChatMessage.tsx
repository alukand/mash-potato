import type { ReactNode } from 'react'
import type { MessageEntry, MessageReactionKind } from '../lib/api'
import { colorForUser } from '../lib/palette'
import { clockTime } from '../lib/timeAgo'
import type { OpenTitle } from '../lib/urlState'
import { Avatar } from './avatars'
import { MESSAGE_REACTIONS } from '../lib/reactions'
import { Arrow, PosterImage } from './ui'

/**
 * One message. Yours run off the right edge in the film's light, everyone
 * else's off the left in the dark, so who said it needs no label in a chat of
 * two. Words open what you can do with them; a film or a list opens itself.
 */
export function ChatMessage({
  message: m,
  mine,
  named,
  startsRun,
  endsRun,
  quoted,
  seen,
  busy,
  onActions,
  onReact,
  onOpenTitle,
  onOpenPlaylist,
}: {
  message: MessageEntry
  mine: boolean
  /** In a group: the first of someone's messages in a row says whose they are. */
  named: boolean
  startsRun: boolean
  endsRun: boolean
  /** Who wrote the message this one answers, when that is known. */
  quoted?: string
  /** "seen" or "seen by 3", under your newest one. */
  seen?: string
  busy: boolean
  onActions: () => void
  onReact: (kind: MessageReactionKind) => void
  onOpenTitle: OpenTitle
  onOpenPlaylist: (playlistId: string) => void
}) {
  const reacted = MESSAGE_REACTIONS.filter((r) => m.reactions[r.kind] > 0)
  const side = mine ? 'items-end' : 'items-start'
  const block = `min-w-0 text-left transition-[filter] active:brightness-110 ${mine ? 'bg-accent text-on-accent' : 'bg-surface text-text'}`
  const film = m.shareTitle
  const list = m.sharePlaylist
  const open =
    film && film.tmdbId !== null
      ? () => onOpenTitle(film.tmdbId as number, film.mediaType)
      : list
        ? () => onOpenPlaylist(list.playlistId)
        : null

  const note: ReactNode = (
    <>
      {m.replyTo && (
        <span className="t-small mb-1.5 block truncate opacity-75">
          {quoted ? `${quoted}: ` : ''}
          {m.replyTo.deleted ? 'Message deleted' : m.replyTo.preview}
        </span>
      )}
      <span className="block whitespace-pre-wrap break-words">{m.body}</span>
    </>
  )

  return (
    <div className={`bleed-x flex flex-col ${side} ${startsRun ? 'mt-5' : 'mt-0.5'}`}>
      {named && startsRun && (
        <span className="mb-1.5 flex items-center gap-2.5 px-5">
          <Avatar avatarKey={m.senderAvatarKey} displayName={m.senderName} color={colorForUser(m.senderId)} size={28} />
          <span className="t-small font-bold">{m.senderName}</span>
        </span>
      )}

      {m.deleted ? (
        <p className="t-body px-5 py-1.5 text-muted">Message deleted</p>
      ) : film || list ? (
        <div className={`flex w-[84%] ${mine ? 'bg-accent text-on-accent' : 'bg-surface text-text'}`}>
          <button type="button" onClick={open ?? onActions} className={`mp-poster-button flex flex-1 flex-col ${block}`}>
            <span className="flex w-full items-stretch">
              {film && <PosterImage path={film.posterPath} name={film.name} className="h-[114px] w-[76px] shrink-0" />}
              <span className={`flex min-w-0 flex-1 flex-col justify-between py-3.5 pr-2 ${film ? 'pl-4' : 'pl-5'}`}>
                <span className="t-h3 line-clamp-3 break-words">{film ? film.name : list?.name}</span>
                <span className="t-small mt-2 flex items-center gap-2.5 font-bold">
                  {film ? (film.mediaType === 'movie' ? 'Film' : 'Show') : 'List'}
                  {open && <Arrow />}
                </span>
              </span>
            </span>
            {(m.body || m.replyTo) && <span className="t-body block w-full px-5 pb-3 pt-2.5">{note}</span>}
          </button>
          {/* the card itself opens the film, so what else there is to do needs its own mark */}
          <button type="button" onClick={onActions} aria-label="More" className="grid w-11 shrink-0 place-items-start justify-center pt-4 active:opacity-60">
            <MoreIcon />
          </button>
        </div>
      ) : (
        <button type="button" onClick={onActions} className={`t-body block max-w-[84%] px-5 py-2.5 ${block}`}>
          {note}
        </button>
      )}

      {reacted.length > 0 && (
        <div className={`mt-0.5 flex flex-wrap gap-0.5 ${mine ? 'justify-end' : ''}`}>
          {reacted.map((r) => (
            <button
              key={r.kind}
              type="button"
              disabled={busy}
              onClick={() => onReact(r.kind)}
              aria-label={`${r.label}, ${m.reactions[r.kind]}`}
              aria-pressed={m.myReaction === r.kind}
              className={`t-small flex min-h-9 items-center gap-1.5 px-3 font-bold ${m.myReaction === r.kind ? 'bg-accent text-on-accent' : 'bg-surface'}`}
            >
              <span aria-hidden>{r.glyph}</span> {m.reactions[r.kind]}
            </button>
          ))}
        </div>
      )}

      {endsRun && (
        <p className="t-small px-5 pt-1.5 text-muted">
          {clockTime(m.createdAt)}
          {seen && `, ${seen}`}
        </p>
      )}
    </div>
  )
}

export function MoreIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="2" y="10" width="4.4" height="4.4" />
      <rect x="9.8" y="10" width="4.4" height="4.4" />
      <rect x="17.6" y="10" width="4.4" height="4.4" />
    </svg>
  )
}
