import type { ReactNode } from 'react'
import { PosterImage } from './ui'

/**
 * A film in a list: its poster standing on the page's edge, its name, a line
 * about it, and at the far end whatever it came here to say (a number, a
 * button). Every list of titles is made of these, stacked 2px apart.
 */
export function TitleRow({
  posterPath,
  name,
  note,
  end,
  onClick,
  disabled,
  label,
}: {
  posterPath: string | null
  name: string
  note?: ReactNode
  /** The far end. A control here needs `onClick` to be absent or stay clear of it. */
  end?: ReactNode
  onClick?: () => void
  disabled?: boolean
  /** Accessible name, when the words on the row are not enough. */
  label?: string
}) {
  const words = (
    <>
      <PosterImage path={posterPath} name={name} className="h-[90px] w-[60px] shrink-0" />
      <span className={`min-w-0 flex-1 py-2 ${end ? '' : 'pr-5'}`}>
        <span className="t-h3 line-clamp-2 break-words">{name}</span>
        {note && <span className="t-small mt-1 block text-muted">{note}</span>}
      </span>
    </>
  )
  return (
    <div className="flex min-w-0 items-center bg-surface">
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          className="mp-poster-button flex min-w-0 flex-1 items-center gap-4 text-left active:bg-surface-2"
        >
          {words}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-4">{words}</div>
      )}
      {end && <div className="flex shrink-0 items-center gap-2 pl-3 pr-5">{end}</div>}
    </div>
  )
}
