import type { ReactNode } from 'react'
import { useBackdrop } from '../hooks/useBackdrop'
import type { MemberInfo } from '../lib/api'
import { colorForMember } from '../lib/palette'
import { formatScore } from '../lib/scoring'
import { showRow } from '../lib/scoreCard'
import { Avatar } from './avatars'
import { Still } from './Film'
import { Arrow, BackButton } from './ui'

/**
 * The top of a card being scored: the film with the lights down, its name, and
 * your own running number beside your face. It stays short on purpose: the
 * rows are the page, and they should all fit under it.
 */
export function ScoringTop({
  title,
  tmdbId,
  mediaType,
  posterPath,
  members,
  userId,
  running,
  set,
  total,
  onBack,
}: {
  title: string
  tmdbId: number | null
  mediaType: 'movie' | 'tv'
  posterPath: string | null
  members: MemberInfo[]
  userId: string
  /** Your weighted number so far; null before the first score. */
  running: number | null
  set: number
  total: number
  onBack: () => void
}) {
  const backdrop = useBackdrop(tmdbId, mediaType)
  const me = members.find((m) => m.userId === userId)
  return (
    <header className="bleed-x relative">
      <Still backdropPath={backdrop} posterPath={posterPath} className="!absolute inset-0" />
      <div className="pt-safe relative px-5 pb-4">
        <div className="flex items-center gap-1">
          <BackButton onClick={onBack} />
          <h1 className="t-h3 min-w-0 truncate" style={{ fontSize: 27 }}>
            {title}
          </h1>
        </div>
        <div className="mt-2 flex min-h-[62px] items-center gap-3">
          <Avatar
            avatarKey={me?.avatarKey}
            displayName={me?.displayName ?? 'You'}
            color={colorForMember(members, userId)}
            size={44}
          />
          {running !== null && (
            <output aria-label="Your score so far" className="t-num" style={{ fontSize: 62 }}>
              {formatScore(running)}
            </output>
          )}
          <p className="t-small font-semibold">
            {total === 0
              ? 'Your card'
              : running === null
                ? 'Tap a number, or drag along the row'
                : set < total
                  ? `so far, ${set} of ${total} set`
                  : 'is your number'}
            <br />
            Only you can see this
          </p>
        </div>
      </div>
    </header>
  )
}

/**
 * The band that locks a card. It rides the bottom of the screen while you
 * score, dim with what is left, and lights up when the card is whole. Tapped
 * too early it takes you to the first empty row instead of sitting there grey.
 */
export function LockBand({
  left,
  disabled,
  onLock,
  children,
}: {
  /** Rows with no score yet, in card order. */
  left: { key: string }[]
  disabled: boolean
  onLock: () => void
  children: ReactNode
}) {
  const ready = left.length === 0
  return (
    <button
      type="button"
      disabled={disabled}
      data-ready={ready || undefined}
      onClick={() => (ready ? onLock() : showRow(left[0].key))}
      className="mp-lock"
    >
      <span className="min-w-0">{children}</span>
      {ready ? <Arrow /> : <span className="t-row shrink-0">{left.length} to go</span>}
    </button>
  )
}

/** The one sentence on a card. A band like the rows above it. */
export function OneSentence({
  id,
  value,
  disabled,
  onChange,
}: {
  id: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <div className="bleed-x mt-0.5">
      <input
        id={id}
        type="text"
        maxLength={140}
        value={value}
        disabled={disabled}
        aria-label="In one sentence, what was it about? Optional."
        placeholder="In one sentence (optional)"
        onChange={(e) => onChange(e.target.value)}
        className="mp-field !px-5"
      />
    </div>
  )
}
