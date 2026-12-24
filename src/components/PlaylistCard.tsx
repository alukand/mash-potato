import { PosterImage, VisibilityChip } from './ui'

/** A list of films as a row: its first posters standing in line, then its name. */
export function PlaylistCard({
  name,
  itemCount,
  posters,
  description,
  visibility,
  onOpen,
}: {
  name: string
  itemCount: number
  /** Poster paths; the first three show. */
  posters: string[]
  description?: string | null
  /** Your own lists only: a public profile's lists are all public. */
  visibility?: 'public' | 'private'
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="mp-poster-button flex w-full items-center gap-4 bg-surface pr-5 text-left active:bg-surface-2"
    >
      <span className="flex h-[78px] w-[156px] shrink-0 gap-0.5 bg-surface-2">
        {posters.slice(0, 3).map((p, i) => (
          <PosterImage key={`${p}-${i}`} path={p} name={name} className="h-full w-[51px] shrink-0" />
        ))}
      </span>
      <span className="min-w-0 flex-1 py-2">
        <span className="t-h3 line-clamp-2 break-words">{name}</span>
        <span className="t-small mt-0.5 flex items-center gap-2 text-muted">
          <span className="min-w-0 truncate">{description || (itemCount === 1 ? '1 title' : `${itemCount} titles`)}</span>
          {visibility && <VisibilityChip isPublic={visibility === 'public'} />}
        </span>
      </span>
    </button>
  )
}
