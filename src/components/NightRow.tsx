import type { ReactNode } from 'react'
import { formatScore } from '../lib/scoring'
import { Film } from './Film'
import { LockIcon, PosterImage } from './ui'

/**
 * One night in a list, in ITS film's light. Stacked, they are the group's
 * history as a paint chart. The number needs the word Mashed at the head of
 * the column, or `end` when the row came to say something else.
 */
export function NightRow({
  posterPath,
  name,
  note,
  mashed,
  end,
  onOpen,
}: {
  posterPath: string | null
  name: string
  note?: ReactNode
  /** Null while the night is sealed for this viewer: the lights stay down. */
  mashed: number | null
  end?: ReactNode
  onOpen: () => void
}) {
  const sealed = mashed === null
  return (
    <Film posterPath={posterPath} lights={sealed ? 'down' : 'up'}>
      <button
        type="button"
        onClick={onOpen}
        className="mp-poster-button flex min-h-[78px] w-full items-center gap-4 pr-5 text-left active:bg-surface"
      >
        <PosterImage path={posterPath} name={name} className="h-[78px] w-[52px] shrink-0" />
        <span className="min-w-0 flex-1 py-2">
          <span className="t-h3 line-clamp-2 break-words">{name}</span>
          {(note || sealed) && <span className="t-small mt-0.5 block text-muted">{sealed ? 'Score it to open it.' : note}</span>}
        </span>
        {sealed ? (
          <LockIcon size={26} />
        ) : (
          (end ?? (
            <span className="t-mash shrink-0" style={{ fontSize: 46 }}>
              <span className="sr-only">Mashed </span>
              {formatScore(mashed)}
            </span>
          ))
        )}
      </button>
    </Film>
  )
}
